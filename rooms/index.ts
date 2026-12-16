// SCRUM-368: `bearmatics-rooms` Worker. One Durable Object `Room` per 4-digit code
// (`idFromName`), WebSocket Hibernation (idle rooms cost nothing), heartbeat "hb" -> "hb-ok"
// answered by Cloudflare without waking the room. The game rules live in `room.ts` (pure).
// Privacy: storage holds only the board, card set, public flag, turn, phase, times and per seat
// (up to 4) a random tab id, the bear look (5 part numbers, signed-in players only), presence,
// pairs and ready; no names, accounts or addresses; everything is deleted with the room. Tab ids
// never leave the server. Nothing is logged (observability off, no console output).
// SCRUM-429 (protocol 4): public rooms are listed by the `Lobby` object (`lobby.ts`); the Room
// tells it every change of its listing (listed / unlisted / gone) and (protocol 5) of its
// number of taken seats.
import { DurableObject } from 'cloudflare:workers';
import { isPexesoSet } from '../src/logic/pexeso';
import {
  CLOSE,
  CREATES_PER_MINUTE,
  PUBLIC_WAITING_PER_CLIENT,
  ROOM_SEATS,
  SEATS,
  encode,
  encodeLook,
  parseLook,
  parseClientMessage,
  parseConnectQuery,
  parseLobbyQuery,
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
  Lobby,
  LOBBY_ADDRESS_HEADER,
  LOBBY_FREE_HEADER,
  ROOM_LOBBY_RETRY_MS,
  ROOM_RESTART_GRACE_MS,
} from './lobby';
import {
  admit,
  connect,
  createRoom,
  disconnect,
  flip,
  isExpired,
  leave,
  nextDeadline,
  isRoomState,
  playAgain,
  reconcile,
  roomSet,
  seatOf,
  seatsTaken,
  snapshot,
  start,
  tick,
  type RoomState,
  type Step,
} from './room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  GUARD: DurableObjectNamespace<Guard>;
  LOBBY: DurableObjectNamespace<Lobby>;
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
  cancelled: CLOSE.cancelled,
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

/** The one Lobby object (public games list). */
const lobbyOf = (env: Env) => env.LOBBY.get(env.LOBBY.idFromName('lobby'));

export { Lobby };

/** Codes tried per create before giving up (each try is one room call). */
const CREATE_TRIES = 8;

/** The room's answer without its internal `x-room-result` header (never sent to browsers). */
const toBrowser = (res: Response): Response =>
  res.webSocket ? new Response(null, { status: 101, webSocket: res.webSocket }) : res;

/**
 * Room -> Worker on a seat answer (internal, dropped by `toBrowser` like `x-room-result`):
 * `unknown` = the Room could not tell the Lobby about itself (it tries again by alarm).
 */
const ROOM_LOBBY_HEADER = 'x-room-lobby';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/health') {
      return Response.json(
        { ok: true, env: env.ROOMS_ENV },
        { headers: { 'cache-control': 'no-store' } },
      );
    }
    if (url.pathname !== '/ws' && url.pathname !== '/lobby') {
      return new Response('not found', { status: 404 });
    }
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }
    if (!originAllowed(req.headers.get('Origin'), env.ROOMS_ENV)) {
      return new Response('forbidden', { status: 403 });
    }
    // Local Playwright rooms server only (see `limitsOff`): no per-client counting.
    const free = limitsOff(env, req.headers.get('CF-Connecting-IP'));
    if (url.pathname === '/lobby') {
      const q = parseLobbyQuery(url.searchParams);
      if (q !== 'ok') return refuse(q);
      // The address goes to the Lobby only for this call; it keeps a salted hash of it as the
      // socket's tag (per-client socket cap) and never stores it.
      const res = await lobbyOf(env).fetch(
        new Request('https://lobby/connect', {
          headers: {
            Upgrade: 'websocket',
            [LOBBY_ADDRESS_HEADER]: limiterAddress(
              req.headers.get('CF-Connecting-IP') ?? 'unknown',
            ),
            [LOBBY_FREE_HEADER]: free ? '1' : '0',
          },
        }),
      );
      return toBrowser(res);
    }
    const p = parseConnectQuery(url.searchParams);
    if (p === 'version' || p === 'bad') return refuse(p);
    const key = await clientKey(req);
    const guard = guardOf(env);
    if (p.op === 'create') {
      // One atomic Guard call: a waiting-room place (and a public one), a create of this minute.
      if (!free && !(await guard.create(key, p.public))) return refuse('slow-down');
      let made = false;
      // A public create also takes a place in the Lobby's total (one atomic call, even when free).
      let reserved = false;
      const lobby = p.public ? lobbyOf(env) : null;
      try {
        if (lobby) {
          reserved = await lobby.reserve();
          if (!reserved) return refuse('slow-down');
        }
        for (let k = 0; k < CREATE_TRIES; k++) {
          const code = randomCode(cryptoRandom);
          const stub = env.ROOM.get(env.ROOM.idFromName(code));
          const res = await stub.fetch(
            new Request(
              internalUrl({
                op: 'create',
                code,
                size: String(p.size),
                set: p.set,
                public: p.public ? '1' : '0',
                tab: p.tab,
                ...(p.look ? { look: encodeLook(p.look) } : {}),
              }),
              req,
            ),
          );
          // 409 = code in use, try another (never sent to browsers)
          if (res.status === 409) continue;
          if (res.headers.get('x-room-result') === 'seat') {
            made = true;
            if (!free) await guard.created(key, code, p.public);
            // The room has a seat but could not tell the Lobby (no row yet): keep the reserved
            // place (it frees itself after LOBBY_RESERVE_MS) so the 30 in total still holds
            // while the Room tells the Lobby again.
            if (res.headers.get(ROOM_LOBBY_HEADER) === 'unknown') reserved = false;
          }
          return toBrowser(res);
        }
        return refuse('bad');
      } finally {
        // The room (if any) is in the Lobby by now: the reserved place is not needed any more.
        if (reserved) await lobby?.release().catch(() => undefined);
        // No room was made (codes taken, the room call failed): the create does not count.
        if (!made && !free) await guard.createFailed(key, p.public).catch(() => undefined);
      }
    }
    // Counted BEFORE the room call (one atomic Guard call). Only a real wrong code stays
    // counted (no-game / expired): a seat (also coming back to one's own seat), a full room,
    // an error answer or a failed room call are refunded (SCRUM-371 re-review #5). A code tapped
    // in the public list (`from=list`) that is gone by now is refunded too, but only when the
    // Lobby listed that code within the last 2 min (no bypass of the guess limit).
    if (!free && !(await guard.join(key))) return refuse('slow-down');
    let outcome: string | null = null;
    try {
      const stub = env.ROOM.get(env.ROOM.idFromName(p.code));
      const res = await stub.fetch(
        new Request(
          internalUrl({
            op: 'join',
            code: p.code,
            tab: p.tab,
            ...(p.look ? { look: encodeLook(p.look) } : {}),
          }),
          req,
        ),
      );
      outcome = res.headers.get('x-room-result');
      return toBrowser(res);
    } finally {
      if (!free) {
        const wrong = outcome === 'no-game' || outcome === 'expired';
        const listed =
          wrong && p.listed === true
            ? await lobbyOf(env)
                .wasListed(p.code)
                .catch(() => false)
            : false;
        if (!wrong || listed) await guard.refund(key).catch(() => undefined);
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
  /** SCRUM-429: public waiting rooms per client (a subset of `waiting`). */
  private readonly publicWaiting = new WaitingRooms(PUBLIC_WAITING_PER_CLIENT, ROOM_WAIT_MS);

  /** A join attempt: false = refuse with slow-down. Counted as wrong until `refund`. */
  join(key: string): boolean {
    return this.joins.attempt(key, Date.now());
  }

  /** The join found a real room (seat or full): it was not a wrong code. */
  refund(key: string): void {
    this.joins.refund(key);
  }

  /**
   * A create: false = refuse with slow-down (WAITING_ROOMS_PER_CLIENT rooms already wait, a
   * public create and PUBLIC_WAITING_PER_CLIENT public rooms already wait, or more than
   * CREATES_PER_MINUTE). Checks and takes every place in this one call; they are held until
   * `created` / `createFailed`.
   */
  create(key: string, isPublic = false): boolean {
    const now = Date.now();
    if (!this.waiting.reserve(key, now)) return false;
    if (isPublic && !this.publicWaiting.reserve(key, now)) {
      this.waiting.cancel(key);
      return false;
    }
    if (this.creates.attempt(key, now)) return true;
    this.waiting.cancel(key);
    if (isPublic) this.publicWaiting.cancel(key);
    return false;
  }

  /** The create made the room `code`: its places wait until `roomDone(code)` or 10 min. */
  created(key: string, code: string, isPublic = false): void {
    const now = Date.now();
    this.waiting.bind(key, code, now);
    if (isPublic) this.publicWaiting.bind(key, code, now);
  }

  /** The create made no room: neither the places nor the create count. */
  createFailed(key: string, isPublic = false): void {
    this.waiting.cancel(key);
    if (isPublic) this.publicWaiting.cancel(key);
    this.creates.refund(key);
  }

  /**
   * The room `code` stopped waiting (Start, or it was deleted): its places are free. Protocol 5:
   * a waiting room after Play again takes no place again (it was counted for its first wait).
   */
  roomDone(code: string): void {
    this.waiting.release(code);
    this.publicWaiting.release(code);
  }
}

type Attachment = { seat: Seat };
const OPEN = 1;

/**
 * How the Lobby should show a room: listed, waiting but unlisted (creator away, or all 4 seats
 * taken), or not at all (private, started, ended, deleted).
 */
export type Listing = 'listed' | 'unlisted' | 'none';
const listingOf = (s: RoomState | null): Listing => {
  if (!s || s.public !== true || s.phase !== 'waiting') return 'none';
  return seatOf(s, 1)?.present && seatsTaken(s) < ROOM_SEATS ? 'listed' : 'unlisted';
};
/** What the Lobby was told: the listing and, for a waiting public room, its taken seats. */
const lobbyKey = (s: RoomState | null): string => {
  const l = listingOf(s);
  return l === 'none' ? l : `${l}:${seatsTaken(s!)}`;
};

export class Room extends DurableObject<Env> {
  private state: RoomState | null = null;
  /** Message limit per open socket (memory only; a hibernated room starts fresh, accepted). */
  private readonly rates = new WeakMap<WebSocket, MessageRate>();
  /**
   * SCRUM-429: what the Lobby was last told about this room (memory; from storage on start):
   * `lobbyKey` (listing + taken seats), or `unknown` after a failed call.
   */
  private listing: string = 'none';
  private listedCode: string | null = null;
  /** One stub for every Lobby call: calls through one stub arrive in the order they were made. */
  private lobbyStub: ReturnType<typeof lobbyOf> | null = null;
  /** A failed Lobby call: tell the Lobby again at this time (Room alarm; memory only). */
  private lobbyRetryAt: number | null = null;
  /** Restarted while listed with no creator socket: reconcile at this time (Room alarm). */
  private graceAt: number | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('hb', 'hb-ok'));
    void ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get<unknown>('s');
      if (stored !== undefined && !isRoomState(stored)) {
        await this.dropOldRoom(stored);
        return;
      }
      this.state = stored ?? null;
      this.listing = lobbyKey(this.state);
      this.listedCode = this.state?.code ?? null;
      // Review #4: restarted (deploy, eviction) while listed, but the creator's socket is gone:
      // give the creator a short grace to reconnect, then the alarm's reconcile unlists it.
      if (listingOf(this.state) === 'listed' && this.sockets(1).length === 0) {
        this.graceAt = Date.now() + ROOM_RESTART_GRACE_MS;
        await this.syncAlarm();
      }
    });
  }

  /**
   * SCRUM-437: a room stored by protocol 4 (2-seat tuples) found after the v5 deploy is deleted
   * cleanly: its (v4) sockets get `version` + close 4003 (the old app shows "doesn't work right
   * now"), storage and alarm are wiped, its Lobby row and Guard place are dropped. No crash.
   */
  private async dropOldRoom(stored: unknown): Promise<void> {
    for (const ws of this.sockets()) {
      try {
        ws.send(encode({ t: 'version' }));
        ws.close(CLOSE.version, 'version');
      } catch {
        // already closing
      }
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    const code = (stored as { code?: unknown } | null)?.code;
    if (typeof code !== 'string') return;
    try {
      await lobbyOf(this.env).remove(code);
    } catch {
      // The Lobby purges a lost row after the wait anyway.
    }
    await this.doneWaiting(code);
  }

  /** The room's next alarm: its own deadline, or an earlier Lobby retry / restart grace. */
  private deadline(): number | null {
    const times = [this.lobbyRetryAt, this.graceAt];
    if (this.state) times.push(nextDeadline(this.state));
    const due = times.filter((t): t is number => t !== null);
    return due.length ? Math.min(...due) : null;
  }

  /** Set the alarm to `deadline()`; no write when it is already set to that. */
  private async syncAlarm(): Promise<void> {
    const want = this.deadline();
    if (want === null || want === (await this.ctx.storage.getAlarm())) return;
    await this.ctx.storage.setAlarm(want);
  }

  /**
   * Tell the Lobby when this room's listing changed (listed / unlisted / gone). Reads the
   * current state synchronously, so interleaved handlers always end with the latest listing.
   * A failed call leaves `unknown` (tried again on the next change and by an alarm in ~5 s) and
   * drops the stub: a stub broken by an error throws on every later call.
   */
  private async syncLobby(): Promise<void> {
    const s = this.state;
    const want = listingOf(s);
    const key = lobbyKey(s);
    if (key === this.listing) return;
    const code = s?.code ?? this.listedCode;
    this.listing = key;
    if (code === null) return;
    this.listedCode = code;
    this.lobbyStub ??= lobbyOf(this.env);
    try {
      if (s && want !== 'none') {
        await this.lobbyStub.update(
          code,
          s.size,
          roomSet(s),
          s.waitSince,
          want === 'listed',
          seatsTaken(s),
        );
      } else await this.lobbyStub.remove(code);
      // (a parallel call through the same stub may have failed meanwhile: keep its retry)
      if (this.listing !== 'unknown') this.lobbyRetryAt = null;
    } catch {
      this.lobbyStub = null;
      this.listing = 'unknown';
      this.lobbyRetryAt = Date.now() + ROOM_LOBBY_RETRY_MS;
      try {
        await this.syncAlarm();
      } catch {
        // The Lobby purges a lost room after the wait anyway.
      }
    }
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

  /**
   * Delete the room: tell connected players why (`expired`, or `cancelled` when the creator left
   * the waiting room / the ended game), close their sockets, wipe storage and alarm.
   */
  private async wipe(tell: boolean, why: 'expired' | 'cancelled' = 'expired'): Promise<void> {
    const waiting = this.state?.phase === 'waiting' ? this.state.code : null;
    for (const ws of this.sockets()) {
      try {
        if (tell) ws.send(encode({ t: why }));
        ws.close(why === 'cancelled' ? CLOSE.cancelled : CLOSE.closed, `room ${why}`);
      } catch {
        // already closing
      }
    }
    this.state = null;
    this.graceAt = this.lobbyRetryAt = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    await this.syncLobby();
    if (waiting !== null) await this.doneWaiting(waiting);
  }

  private async apply(step: Step, tell = true, force = false): Promise<void> {
    if (step.state === null) return this.wipe(tell, step.gone);
    // Nothing changed (illegal flip, repeated again, start from seat 2, ...): no storage write,
    // no alarm reset. `force` (the alarm): a fired alarm is gone, so always set the next one.
    if (!force && step.state === this.state && !step.changed) return;
    const started = this.state?.phase === 'waiting' && step.state.phase !== 'waiting';
    this.state = step.state;
    await this.ctx.storage.put('s', step.state);
    // The room's deadline, or an earlier Lobby retry / restart grace (no write when unchanged).
    await this.syncAlarm();
    if (step.changed) {
      const now = Date.now();
      for (const seat of SEATS) {
        if (!seatOf(step.state, seat)) {
          // A seat freed while a socket of it is still open (not ready at Start, a left seat
          // that came back to watch, freed at Play again): the new game goes on without it.
          for (const ws of this.sockets(seat)) {
            try {
              ws.send(encode({ t: 'full' }));
              ws.close(CLOSE.full, 'full');
            } catch {
              // already closing
            }
          }
          continue;
        }
        const s = snapshot(step.state, seat);
        this.send(seat, encode({ t: 'state', s, ...(step.ev ? { ev: step.ev } : {}), now }));
      }
    }
    // After the snapshots (a joined player sees the room without waiting for the Lobby/Guard).
    await this.syncLobby();
    // The first Start frees the creator's waiting place in the Guard (a later one is a no-op).
    if (started) await this.doneWaiting(step.state.code);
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
    // The Worker checked the look (parseConnectQuery); anything else here = guest.
    const look = parseLook(q.get('look') ?? '');
    const now = Date.now();
    if (op === 'create') {
      if (this.state && !isExpired(this.state, now)) return new Response(null, { status: 409 });
      if (this.state) await this.wipe(true);
      const size = Number(q.get('size')) as RoomState['size'];
      // The Worker checked the set (parseConnectQuery); an unknown one here deals Classic.
      const set = q.get('set');
      const isPublic = q.get('public') === '1';
      this.state = createRoom(
        code,
        size,
        isPexesoSet(set) ? set : 'classic',
        tab,
        now,
        isPublic,
        look,
      );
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
    await this.apply(connect(state, a.seat, tab, look));
    return new Response(null, {
      status: 101,
      webSocket: pair[0],
      headers: {
        'x-room-result': 'seat',
        ...(this.listing === 'unknown' ? { [ROOM_LOBBY_HEADER]: 'unknown' } : {}),
      },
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
    else if (m.t === 'start') await this.apply(start(state, seat, cryptoRandom));
    else if (m.t === 'again') await this.apply(playAgain(state, seat, now));
    else if (m.t === 'leave') {
      try {
        ws.close(CLOSE.left, 'left');
      } catch {
        // already closing
      }
      // The leaver's socket is closed (`left`); a cancel tells everyone else.
      await this.apply(leave(state, seat, now));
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

  /**
   * QA L3 (Lobby -> Room, once per Lobby start for each room listed then): a Room restarted by
   * a deploy is only constructed again when something wakes it, so a creator who never came
   * back stayed listed until the wait ended. Reconcile with the live sockets now (no creator
   * socket = away, unlisted; the Lobby is told as on any change) and answer the listing. No
   * write when nothing changed.
   */
  async check(): Promise<Listing> {
    const state = this.state;
    if (!state) return 'none';
    const next = reconcile(state, this.connectedSeats(), Date.now());
    if (next !== state) {
      // The restart grace (if this start set one) is done by this check.
      this.graceAt = null;
      await this.apply({ state: next, changed: true });
    } else if (this.listing === 'unknown') await this.syncLobby();
    return listingOf(this.state);
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    // A due Lobby retry / restart grace is handled now (the fired alarm is gone).
    if (this.lobbyRetryAt !== null && this.lobbyRetryAt <= now) this.lobbyRetryAt = null;
    if (this.graceAt !== null && this.graceAt <= now) this.graceAt = null;
    if (!this.state) {
      await this.ctx.storage.deleteAll();
      // A deleted room whose `remove` failed: tell the Lobby again (re-arms on failure).
      await this.syncLobby();
      return;
    }
    // reconcile: a creator who did not come back after a restart is away (unlisted); apply
    // (force) sets the next alarm and tells the Lobby again if its last call failed.
    await this.apply(tick(reconcile(this.state, this.connectedSeats(), now), now), true, true);
  }
}
