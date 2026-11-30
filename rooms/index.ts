// SCRUM-368: `bearmatics-rooms` Worker. One Durable Object `Room` per 4-digit code
// (`idFromName`), WebSocket Hibernation (idle rooms cost nothing), heartbeat "hb" -> "hb-ok"
// answered by Cloudflare without waking the room. The game rules live in `room.ts` (pure).
// Privacy: storage holds only the board, turn, scores, phase, times and two random tab ids;
// no names, accounts or addresses. Nothing is logged (observability off, no console output).
import { DurableObject } from 'cloudflare:workers';
import {
  CLOSE,
  encode,
  parseClientMessage,
  parseConnectQuery,
  type Seat,
  type TerminalReason,
} from '../shared/roomsProtocol';
import { originAllowed, randomCode, WrongJoinLimiter, type RoomsEnvName } from './guard';
import {
  admit,
  connect,
  createRoom,
  disconnect,
  flip,
  isExpired,
  leave,
  nextDeadline,
  playAgain,
  reconcile,
  snapshot,
  tick,
  type RoomState,
  type Step,
} from './room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  GUARD: DurableObjectNamespace<Guard>;
  ROOMS_ENV: RoomsEnvName;
}

const CLOSE_FOR: Record<TerminalReason, number> = {
  full: CLOSE.full,
  'no-game': CLOSE.noGame,
  expired: CLOSE.closed,
  'slow-down': CLOSE.slowDown,
  version: CLOSE.version,
  bad: CLOSE.bad,
};

/** Answer a WebSocket upgrade with one message and a close (a plain HTTP error makes browsers retry forever). */
export function refuse(reason: TerminalReason): Response {
  const pair = new WebSocketPair();
  pair[1].accept();
  pair[1].send(encode({ t: reason }));
  pair[1].close(CLOSE_FOR[reason], reason);
  return new Response(null, { status: 101, webSocket: pair[0] });
}

/** A hash of the client's address, only for the wrong-join counter in memory. */
async function clientKey(req: Request): Promise<string> {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const data = new TextEncoder().encode(`bearmatics-rooms:${ip}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

const internalUrl = (q: Record<string, string>) =>
  `https://room/connect?${new URLSearchParams(q).toString()}`;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/health') {
      return Response.json(
        { ok: true, env: env.ROOMS_ENV },
        { headers: { 'cache-control': 'no-store' } },
      );
    }
    if (url.pathname !== '/ws') return new Response('not found', { status: 404 });
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }
    if (!originAllowed(req.headers.get('Origin'), env.ROOMS_ENV)) {
      return new Response('forbidden', { status: 403 });
    }
    const p = parseConnectQuery(url.searchParams);
    if (p === 'version' || p === 'bad') return refuse(p);
    if (p.op === 'create') {
      for (let k = 0; k < 40; k++) {
        const code = randomCode(Math.random);
        const stub = env.ROOM.get(env.ROOM.idFromName(code));
        const res = await stub.fetch(
          new Request(internalUrl({ op: 'create', code, size: String(p.size), tab: p.tab }), req),
        );
        if (res.status !== 409) return res; // 409 = code in use, try another (never sent to browsers)
      }
      return refuse('bad');
    }
    const key = await clientKey(req);
    const guard = env.GUARD.get(env.GUARD.idFromName('wrong-joins'));
    if (await guard.blocked(key)) return refuse('slow-down');
    const stub = env.ROOM.get(env.ROOM.idFromName(p.code));
    const res = await stub.fetch(
      new Request(internalUrl({ op: 'join', code: p.code, tab: p.tab }), req),
    );
    const outcome = res.headers.get('x-room-result');
    if (outcome === 'no-game' || outcome === 'expired') await guard.wrong(key);
    return res;
  },
} satisfies ExportedHandler<Env>;

/** Wrong-join counter shared by every Worker instance; memory only, nothing in storage. */
export class Guard extends DurableObject<Env> {
  private readonly limiter = new WrongJoinLimiter();

  blocked(key: string): boolean {
    return this.limiter.blocked(key, Date.now());
  }

  wrong(key: string): void {
    this.limiter.wrong(key, Date.now());
  }
}

type Attachment = { seat: Seat };
const OPEN = 1;

export class Room extends DurableObject<Env> {
  private state: RoomState | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('hb', 'hb-ok'));
    void ctx.blockConcurrencyWhile(async () => {
      this.state = (await ctx.storage.get<RoomState>('s')) ?? null;
    });
  }

  private sockets(seat?: Seat): WebSocket[] {
    return this.ctx
      .getWebSockets(seat ? `s${seat}` : undefined)
      .filter((ws) => ws.readyState === OPEN);
  }

  private connectedSeats(except?: WebSocket): Set<Seat> {
    const seats = new Set<Seat>();
    for (const ws of this.sockets()) {
      if (ws !== except) seats.add((ws.deserializeAttachment() as Attachment).seat);
    }
    return seats;
  }

  /** Delete the room: tell connected players, close their sockets, wipe storage and alarm. */
  private async wipe(tell: boolean): Promise<void> {
    for (const ws of this.sockets()) {
      try {
        if (tell) ws.send(encode({ t: 'expired' }));
        ws.close(CLOSE.closed, 'room closed');
      } catch {
        // already closing
      }
    }
    this.state = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  private async apply(step: Step, tell = true): Promise<void> {
    if (step.state === null) return this.wipe(tell);
    this.state = step.state;
    await this.ctx.storage.put('s', step.state);
    await this.ctx.storage.setAlarm(nextDeadline(step.state));
    for (const note of step.notes) this.send(note.to, encode({ t: note.t }));
    if (!step.changed) return;
    const now = Date.now();
    for (const seat of [1, 2] as const) {
      const s = snapshot(step.state, seat);
      this.send(seat, encode({ t: 'state', s, ...(step.ev ? { ev: step.ev } : {}), now }));
    }
  }

  private send(seat: Seat, text: string): void {
    for (const ws of this.sockets(seat)) {
      try {
        ws.send(text);
      } catch {
        // closing; its close handler cleans up
      }
    }
  }

  async fetch(req: Request): Promise<Response> {
    const q = new URL(req.url).searchParams;
    const op = q.get('op');
    const code = q.get('code') ?? '';
    const tab = q.get('tab') ?? '';
    const now = Date.now();
    if (op === 'create') {
      if (this.state && !isExpired(this.state, now)) return new Response(null, { status: 409 });
      if (this.state) await this.wipe(true);
      const size = Number(q.get('size')) as RoomState['size'];
      this.state = createRoom(code, size, tab, now);
    }
    const a = admit(this.state, tab, now);
    if (a.kind !== 'seat') {
      if (a.kind === 'expired') await this.wipe(true);
      const res = refuse(a.kind);
      return new Response(null, {
        status: 101,
        webSocket: res.webSocket,
        headers: { 'x-room-result': a.kind },
      });
    }
    const state = reconcile(this.state!, this.connectedSeats(), now);
    // A reconnect or reload replaces the seat's old (maybe half-dead) socket.
    for (const old of this.sockets(a.seat)) old.close(CLOSE.replaced, 'replaced');
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], [`s${a.seat}`]);
    pair[1].serializeAttachment({ seat: a.seat } satisfies Attachment);
    await this.apply(connect(state, a.seat, tab, now, Math.random));
    return new Response(null, {
      status: 101,
      webSocket: pair[0],
      headers: { 'x-room-result': 'seat' },
    });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const m = parseClientMessage(raw);
    if (m === null) return;
    if (m === 'version') {
      ws.send(encode({ t: 'version' }));
      ws.close(CLOSE.version, 'version');
      return;
    }
    const now = Date.now();
    if (m.t === 'ping') {
      ws.send(encode({ t: 'pong', c: m.c, now }));
      return;
    }
    const { seat } = ws.deserializeAttachment() as Attachment;
    const state = this.state;
    if (!state || isExpired(state, now)) {
      await this.wipe(true);
      return;
    }
    if (m.t === 'flip') await this.apply(flip(state, seat, m.i, now));
    else if (m.t === 'again') await this.apply(playAgain(state, seat, Math.random));
    else if (m.t === 'leave') {
      try {
        ws.close(CLOSE.left, 'left');
      } catch {
        // already closing
      }
      await this.apply(leave(state, seat, now), false);
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye');
    } catch {
      // already closed
    }
    const { seat } = ws.deserializeAttachment() as Attachment;
    // Another open socket of the same seat (a reconnect replaced this one): still present.
    if (!this.state || this.connectedSeats(ws).has(seat)) return;
    await this.apply(disconnect(this.state, seat, Date.now()));
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws, 1011);
  }

  async alarm(): Promise<void> {
    if (!this.state) {
      await this.ctx.storage.deleteAll();
      return;
    }
    const now = Date.now();
    await this.apply(tick(reconcile(this.state, this.connectedSeats(), now), now));
  }
}
