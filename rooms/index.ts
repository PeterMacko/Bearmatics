// SCRUM-368: `bearmatics-rooms` Worker. One Durable Object `Room` per 4-digit code
// (`idFromName`), WebSocket Hibernation (idle rooms cost nothing), heartbeat "hb" -> "hb-ok"
// answered by Cloudflare without waking the room. The game rules live in `room.ts` (pure).
// Privacy: storage holds only the board, card set, turn, scores, phase, times and two random tab ids;
// no names, accounts or addresses. Nothing is logged (observability off, no console output).
import { DurableObject } from 'cloudflare:workers';
import { isPexesoSet } from '../src/logic/pexeso';
import {
  CLOSE,
  CREATES_PER_MINUTE,
  encode,
  parseClientMessage,
  parseConnectQuery,
  type Seat,
  ROOM_WAIT_MS,
  type TerminalReason,
  WAITING_ROOMS_PER_CLIENT,
  WRONG_JOINS_PER_MINUTE,
} from '../shared/roomsProtocol';
import {
  cryptoRandom,
  limiterAddress,
  limitsOff,
  MessageRate,
  originAllowed,
  randomCode,
  SlidingLimiter,
  WaitingRooms,
  type RoomsEnvName,
} from './guard';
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
  /** Local Playwright rooms server only (`wrangler dev --var`); never set in wrangler.jsonc. */
  ROOMS_LOCAL_NO_LIMITS?: string;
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

/**
 * A hash of the client's address (IPv4 in full, IPv6 by its /64), only for the wrong-join and
 * create counters in memory.
 */
async function clientKey(req: Request): Promise<string> {
  const ip = limiterAddress(req.headers.get('CF-Connecting-IP') ?? 'unknown');
  const data = new TextEncoder().encode(`bearmatics-rooms:${ip}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

const internalUrl = (q: Record<string, string>) =>
  `https://room/connect?${new URLSearchParams(q).toString()}`;

/** The one Guard object (its name predates the create limits). */
const guardOf = (env: Env) => env.GUARD.get(env.GUARD.idFromName('wrong-joins'));

/** Codes tried per create before giving up (each try is one room call). */
const CREATE_TRIES = 8;

/** The room's answer without its internal `x-room-result` header (never sent to browsers). */
const toBrowser = (res: Response): Response =>
  res.webSocket ? new Response(null, { status: 101, webSocket: res.webSocket }) : res;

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
    const key = await clientKey(req);
    const guard = guardOf(env);
    // Local Playwright rooms server only (see `limitsOff`): no Guard counting at all.
    const free = limitsOff(env, req.headers.get('CF-Connecting-IP'));
    if (p.op === 'create') {
      // One atomic Guard call: a waiting-room place and a create of this minute.
      if (!free && !(await guard.create(key))) return refuse('slow-down');
      let made = false;
      try {
        for (let k = 0; k < CREATE_TRIES; k++) {
          const code = randomCode(cryptoRandom);
          const stub = env.ROOM.get(env.ROOM.idFromName(code));
          const res = await stub.fetch(
            new Request(
              internalUrl({ op: 'create', code, size: String(p.size), set: p.set, tab: p.tab }),
              req,
            ),
          );
          // 409 = code in use, try another (never sent to browsers)
          if (res.status === 409) continue;
          if (res.headers.get('x-room-result') === 'seat') {
            made = true;
            if (!free) await guard.created(key, code);
          }
          return toBrowser(res);
        }
        return refuse('bad');
      } finally {
        // No room was made (codes taken, the room call failed): the create does not count.
        if (!made && !free) await guard.createFailed(key).catch(() => undefined);
      }
    }
    // Counted BEFORE the room call (one atomic Guard call). Only a real wrong code stays
    // counted (no-game / expired): a seat (also coming back to one's own seat), a full room,
    // an error answer or a failed room call are refunded (SCRUM-371 re-review #5).
    if (!free && !(await guard.join(key))) return refuse('slow-down');
    let outcome: string | null = null;
    try {
      const stub = env.ROOM.get(env.ROOM.idFromName(p.code));
      const res = await stub.fetch(
        new Request(internalUrl({ op: 'join', code: p.code, tab: p.tab }), req),
      );
      outcome = res.headers.get('x-room-result');
      return toBrowser(res);
    } finally {
      if (!free && outcome !== 'no-game' && outcome !== 'expired') {
        await guard.refund(key).catch(() => undefined);
      }
    }
  },
} satisfies ExportedHandler<Env>;

/**
 * Wrong-join, create and waiting-room counters shared by every Worker instance; memory only, nothing in
 * storage (a restart or redeploy of the Guard forgets them, accepted). Each method checks and
 * counts in one call: a Durable Object runs one call at a time, so parallel requests cannot all
 * pass a check before any of them is counted.
 */
export class Guard extends DurableObject<Env> {
  private readonly joins = new SlidingLimiter(WRONG_JOINS_PER_MINUTE);
  private readonly creates = new SlidingLimiter(CREATES_PER_MINUTE);
  private readonly waiting = new WaitingRooms(WAITING_ROOMS_PER_CLIENT, ROOM_WAIT_MS);

  /** A join attempt: false = refuse with slow-down. Counted as wrong until `refund`. */
  join(key: string): boolean {
    return this.joins.attempt(key, Date.now());
  }

  /** The join found a real room (seat or full): it was not a wrong code. */
  refund(key: string): void {
    this.joins.refund(key);
  }

  /**
   * A create: false = refuse with slow-down (WAITING_ROOMS_PER_CLIENT rooms already wait, or
   * more than CREATES_PER_MINUTE). Takes a waiting place until `created` / `createFailed`.
   */
  create(key: string): boolean {
    const now = Date.now();
    if (!this.waiting.reserve(key, now)) return false;
    if (this.creates.attempt(key, now)) return true;
    this.waiting.cancel(key);
    return false;
  }

  /** The create made the room `code`: its place waits until `roomDone(code)` or 10 min. */
  created(key: string, code: string): void {
    this.waiting.bind(key, code, Date.now());
  }

  /** The create made no room: neither the place nor the create counts. */
  createFailed(key: string): void {
    this.waiting.cancel(key);
    this.creates.refund(key);
  }

  /** The room `code` stopped waiting (a friend joined, or it was deleted): its place is free. */
  roomDone(code: string): void {
    this.waiting.release(code);
  }
}

type Attachment = { seat: Seat };
const OPEN = 1;

export class Room extends DurableObject<Env> {
  private state: RoomState | null = null;
  /** Message limit per open socket (memory only; a hibernated room starts fresh, accepted). */
  private readonly rates = new WeakMap<WebSocket, MessageRate>();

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

  /** The waiting room stopped waiting: free its creator's waiting place in the Guard. */
  private async doneWaiting(code: string): Promise<void> {
    try {
      await guardOf(this.env).roomDone(code);
    } catch {
      // The place frees itself after 10 min anyway.
    }
  }

  /** Delete the room: tell connected players, close their sockets, wipe storage and alarm. */
  private async wipe(tell: boolean): Promise<void> {
    const waiting = this.state?.phase === 'waiting' ? this.state.code : null;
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
    if (waiting !== null) await this.doneWaiting(waiting);
  }

  private async apply(step: Step, tell = true, force = false): Promise<void> {
    if (step.state === null) return this.wipe(tell);
    // Nothing changed (illegal flip, repeated again, ...): no storage write, no alarm reset.
    // `force` (the alarm): a fired alarm is gone, so always set the next one.
    if (!force && step.state === this.state && !step.changed && step.notes.length === 0) return;
    const joined = this.state?.phase === 'waiting' && step.state.phase !== 'waiting';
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
    // After the snapshots (a joined friend sees the board without waiting for the Guard).
    if (joined) await this.doneWaiting(step.state.code);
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
      // The Worker checked the set (parseConnectQuery); an unknown one here deals Classic.
      const set = q.get('set');
      this.state = createRoom(code, size, isPexesoSet(set) ? set : 'classic', tab, now);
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
    await this.apply(connect(state, a.seat, tab, now, cryptoRandom));
    return new Response(null, {
      status: 101,
      webSocket: pair[0],
      headers: { 'x-room-result': 'seat' },
    });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    let rate = this.rates.get(ws);
    if (!rate) this.rates.set(ws, (rate = new MessageRate()));
    const allowed = rate.take(Date.now());
    if (allowed === 'drop') return;
    if (allowed === 'close') {
      // Flooding: the app shows "can't connect" for `bad`; the seat goes away as on any close.
      try {
        ws.send(encode({ t: 'bad' }));
        ws.close(CLOSE.bad, 'bad');
      } catch {
        // already closing
      }
      return;
    }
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
    else if (m.t === 'again') await this.apply(playAgain(state, seat, cryptoRandom));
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
    await this.apply(tick(reconcile(this.state, this.connectedSeats(), now), now), true, true);
  }
}
