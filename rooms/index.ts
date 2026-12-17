// SCRUM-368: `bearmatics-rooms` Worker. One Durable Object `Room` per 4-digit code
// (`idFromName`), WebSocket Hibernation (idle rooms cost nothing), heartbeat "hb" -> "hb-ok"
// answered by Cloudflare without waking the room. The game rules live in `room.ts` (pure).
// Privacy: storage holds only the game and its settings (protocol 7: Pexeso size + card set, or
// the Trail race level), the board, public flag, turn, phase, times and per seat
// (up to 4) a random tab id, the bear look (5 part numbers, signed-in players only), presence,
// pairs and ready; no names, accounts or addresses; everything is deleted with the room. Tab ids
// never leave the server. The code logs nothing (no console output: no moves, lines, times or
// names); Cloudflare's own request logs are on (SCRUM-447, see wrangler.jsonc).
// SCRUM-429 (protocol 4): public rooms are listed by the `Lobby` object (`lobby.ts`); the Room
// tells it every change of its listing (listed / unlisted / gone) and (protocol 5) of its
// number of taken seats and (protocol 6) of what it plays (a trail room's level).
// SCRUM-456 (protocol 7): the creator's settings changes in the waiting room (`setSettings`, one
// rule for every game) update the room, every seat and (throttled) the lobby row.
// SCRUM-447 (protocol 6): Trail race rooms. Storage adds, for a trail room, the level, goAt, the
// round's puzzle (with its solution, never sent), per seat the race state/ms and the accepted
// solved line of the current round; the alarm also fires the countdown's go and the time limit.
// The puzzle is generated at go with crypto random (`rng`).
import { DurableObject } from 'cloudflare:workers';
import { settingsFromQuery, settingsToQuery } from '../shared/roomSettings';
import {
  CLOSE,
  CREATES_PER_MINUTE,
  PUBLIC_WAITING_PER_CLIENT,
  ROOM_SEATS,
  SEATS,
  encode,
  encodeLook,
  isRoomGame,
  parseLook,
  ROOM_GAMES,
  ROOM_SETTINGS,
  sameKind,
  parseClientMessage,
  parseConnectQuery,
  parseLobbyQuery,
  type RoomKind,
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
  ROOM_SETTINGS_SYNC_MS,
} from './lobby';
import {
  admit,
  connect,
  createRoom,
  disconnect,
  flip,
  isExpired,
  kindOf,
  leave,
  nextDeadline,
  isRoomState,
  playAgain,
  reconcile,
  seatOf,
  seatsTaken,
  sendLine,
  setSettings,
  snapshot,
  start,
  tick,
  TRAIL_GO_LATE_MS,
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
  /**
   * SCRUM-447, local Playwright rooms server only (`--var ROOMS_LOCAL_TRAIL_LIMIT_MS:20000`):
   * the time limit of trail rooms created there. Used only together with the no-limits switch
   * (preview env + loopback client + ROOMS_LOCAL_NO_LIMITS); never set in wrangler.jsonc.
   */
  ROOMS_LOCAL_TRAIL_LIMIT_MS?: string;
}

/** A local e2e trail time limit: 1 s .. 10 min, whole ms; anything else = none. */
export function localTrailLimit(raw: string | undefined): number | null {
  if (raw === undefined || !/^[1-9][0-9]{3,5}$/.test(raw)) return null;
  const ms = Number(raw);
  return ms >= 1000 && ms <= 600_000 ? ms : null;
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
 * A salted hash of the client's address (IPv4 in full, IPv6 by its /64), only for the wrong-join
 * and create counters in memory and (SCRUM-437 review #1/#2) the creator's socket attachment,
 * so the creator's Play again can be counted after a Guard restart. The salt is a random secret
 * the Guard keeps in its storage (not about any player), so the hash cannot be reversed by
 * hashing every IPv4 address, and stays the same across restarts.
 */
async function clientKey(req: Request, salt: string): Promise<string> {
  const ip = limiterAddress(req.headers.get('CF-Connecting-IP') ?? 'unknown');
  const data = new TextEncoder().encode(`bearmatics-rooms:${salt}:${ip}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A client key as made by `clientKey` (anything else from a request is ignored). */
const CLIENT_KEY_RE = /^[0-9a-f]{32}$/;

/** The Guard's salt, fetched once per Worker instance (per Guard namespace; a failure retries). */
const salts = new WeakMap<object, Promise<string>>();
function saltOf(env: Env): Promise<string> {
  let p = salts.get(env.GUARD);
  if (!p) {
    p = guardOf(env)
      .salt()
      .catch((e: unknown) => {
        salts.delete(env.GUARD);
        throw e;
      });
    salts.set(env.GUARD, p);
  }
  return p;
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
    const guard = guardOf(env);
    const key = await clientKey(req, await saltOf(env));
    // The creator's socket keeps the key (review #1/#2), never on the local no-limits server.
    const client: Record<string, string> = free ? {} : { client: key };
    if (p.op === 'create') {
      // SCRUM-447: a short trail time limit only on the local no-limits e2e server.
      const limit = free ? localTrailLimit(env.ROOMS_LOCAL_TRAIL_LIMIT_MS) : null;
      const trailLimit: Record<string, string> = limit !== null ? { limit: String(limit) } : {};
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
                game: p.game,
                ...Object.fromEntries(settingsToQuery(p.game, p.settings)),
                ...trailLimit,
                public: p.public ? '1' : '0',
                tab: p.tab,
                ...(p.look ? { look: encodeLook(p.look) } : {}),
                ...client,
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
            ...client,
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
 * Wrong-join, create and waiting-room counters shared by every Worker instance; memory only (a
 * restart or redeploy of the Guard forgets them, accepted). The only thing in storage is the
 * random salt of client keys (`salt`). Each method checks and counts in one call: a Durable
 * Object runs one call at a time, so parallel requests cannot all pass a check before any of
 * them is counted.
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
   * The room `code` was deleted (expired, cancelled, gone): its places (waiting or paused) are
   * free.
   */
  roomDone(code: string): void {
    this.waiting.release(code);
    this.publicWaiting.release(code);
  }

  /**
   * SCRUM-437 review #1/#2: the room `code` started. Its places count nothing now but stay
   * (paused, memory only, 10 min from now) so the creator's Play again can take them again.
   */
  roomStarted(code: string): void {
    const now = Date.now();
    this.waiting.pause(code, now);
    this.publicWaiting.pause(code, now);
  }

  /**
   * SCRUM-437 review #1/#2: the creator's Play again reopens the waiting room `code`: take its
   * creator client's places again, exactly like a create (WAITING_ROOMS_PER_CLIENT, and for a
   * public room PUBLIC_WAITING_PER_CLIENT; no create-per-minute count), each for a fresh 10
   * min. The client is the one that created the room (paused place), or `key` (the creator's
   * socket) when this Guard does not know the room (restarted since). One atomic call; false =
   * refused, nothing taken (the room stays ended).
   */
  rewait(code: string, key: string | null, isPublic: boolean): boolean {
    const now = Date.now();
    if (!this.waiting.rewait(code, key, now)) return false;
    if (isPublic && !this.publicWaiting.rewait(code, key, now)) {
      this.waiting.pause(code, now); // back as it was: paused
      return false;
    }
    return true;
  }

  /**
   * SCRUM-437 review #1: the reopened public room `code` is not listed (the 30 public games are
   * full): it waits as a private one, so its public place is free.
   */
  offList(code: string): void {
    this.publicWaiting.release(code);
  }

  /**
   * The random salt of client keys (see `clientKey` in the Worker): made once, kept in storage
   * for good (a random secret, not about any player); the only thing the Guard stores.
   */
  salt(): Promise<string> {
    this.saltHex ??= this.loadSalt().catch((e: unknown) => {
      this.saltHex = null;
      throw e;
    });
    return this.saltHex;
  }

  private saltHex: Promise<string> | null = null;

  private async loadSalt(): Promise<string> {
    let hex = await this.ctx.storage.get<string>(GUARD_SALT_KEY);
    if (typeof hex !== 'string' || !/^[0-9a-f]{64}$/.test(hex)) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      await this.ctx.storage.put(GUARD_SALT_KEY, hex);
    }
    return hex;
  }
}

/** Guard storage key of the client-key salt. */
const GUARD_SALT_KEY = 'salt';

/**
 * Kept with each socket (Cloudflare keeps it while the socket is open, never in our storage):
 * the seat and, for seat 1 only, the creator's salted client key (review #1/#2: the creator's
 * Play again is counted for that client even after a Guard restart).
 */
type Attachment = { seat: Seat; key?: string };
const OPEN = 1;

/**
 * How the Lobby should show a room: listed, waiting but unlisted (creator away, or all 4 seats
 * taken), or not at all (private, started, ended, deleted, or reopened off the list because
 * the 30 public games were full).
 */
export type Listing = 'listed' | 'unlisted' | 'none';
const listingOf = (s: RoomState | null): Listing => {
  if (!s || s.public !== true || s.offList === true || s.phase !== 'waiting') return 'none';
  return seatOf(s, 1)?.present && seatsTaken(s) < ROOM_SEATS ? 'listed' : 'unlisted';
};
/**
 * What the Lobby was told about a room: nothing (`none`), or a row (listed / unlisted) with its
 * taken seats and what it plays (game + settings, protocol 7); `unknown` after a failed call.
 */
type Told =
  | 'none'
  | 'unknown'
  | Readonly<{ listing: 'listed' | 'unlisted'; players: number; kind: RoomKind }>;
const lobbyKey = (s: RoomState | null): Told => {
  const l = listingOf(s);
  return l === 'none' ? 'none' : { listing: l, players: seatsTaken(s!), kind: kindOf(s!) };
};
type Row = Exclude<Told, 'none' | 'unknown'>;
const isRow = (t: Told): t is Row => typeof t === 'object';
/** Same thing told (no Lobby call): same listing, players and kind (settingsEqual). */
const sameTold = (a: Told, b: Told): boolean =>
  isRow(a) && isRow(b)
    ? a.listing === b.listing && a.players === b.players && sameKind(a.kind, b.kind)
    : a === b;
/** Both are rows and what they play differs (a settings change). */
const kindChanged = (told: Told, next: Told): boolean =>
  isRow(told) && isRow(next) && !sameKind(told.kind, next.kind);
/** Review #1: from `told` to `next` only the settings changed (same listing and players). */
const settingsOnly = (told: Told, next: Told): boolean =>
  isRow(told) &&
  isRow(next) &&
  told.listing === next.listing &&
  told.players === next.players &&
  kindChanged(told, next);

export class Room extends DurableObject<Env> {
  private state: RoomState | null = null;
  /** Random source of deals and trail puzzles (crypto; a test may put a seeded one here). */
  rng: () => number = cryptoRandom;
  /** Message limit per open socket (memory only; a hibernated room starts fresh, accepted). */
  private readonly rates = new WeakMap<WebSocket, MessageRate>();
  /**
   * SCRUM-429: what the Lobby was last told about this room (memory; from storage on start):
   * `lobbyKey` (listing + taken seats), or `unknown` after a failed call and after a restart
   * of a room that has a row (rv-server #1).
   */
  private listing: Told = 'none';
  private listedCode: string | null = null;
  /** One stub for every Lobby call: calls through one stub arrive in the order they were made. */
  private lobbyStub: ReturnType<typeof lobbyOf> | null = null;
  /** A failed Lobby call: tell the Lobby again at this time (Room alarm; memory only). */
  private lobbyRetryAt: number | null = null;
  /** Restarted while listed with no creator socket: reconcile at this time (Room alarm). */
  private graceAt: number | null = null;
  /**
   * Review #1 (memory only): when the Lobby was last told a settings change, and a
   * settings-only change held back until this time (Room alarm; then one call with the latest
   * settings).
   */
  private settingsSyncAt: number | null = null;
  private lobbySyncAt: number | null = null;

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
      // rv-server #1: storage says what the room IS, not what the Lobby was told (a held-back
      // settings sync lived only in memory). A room with a row starts `unknown`, so its first
      // alarm/event sends one `update`; the Lobby skips it (no write, no push) if unchanged.
      this.listing = lobbyKey(this.state) === 'none' ? 'none' : 'unknown';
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

  /** The room's next alarm: its own deadline, or an earlier Lobby retry / restart grace / held-back settings sync. */
  private deadline(): number | null {
    const times = [this.lobbyRetryAt, this.graceAt, this.lobbySyncAt];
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
   * Review #1: a settings-only change goes no sooner than ROOM_SETTINGS_SYNC_MS after the last
   * settings call (held back by the Room alarm; the alarm's sync sends the latest settings).
   */
  private async syncLobby(): Promise<void> {
    const s = this.state;
    const want = listingOf(s);
    const key = lobbyKey(s);
    if (sameTold(key, this.listing)) {
      this.lobbySyncAt = null;
      return;
    }
    const now = Date.now();
    if (settingsOnly(this.listing, key) && this.settingsSyncAt !== null) {
      const due = this.settingsSyncAt + ROOM_SETTINGS_SYNC_MS;
      if (now < due) {
        if (this.lobbySyncAt !== due) {
          this.lobbySyncAt = due;
          try {
            await this.syncAlarm();
          } catch {
            // The next change or alarm tells the Lobby.
          }
        }
        return;
      }
    }
    if (kindChanged(this.listing, key)) this.settingsSyncAt = now;
    this.lobbySyncAt = null;
    const code = s?.code ?? this.listedCode;
    this.listing = key;
    if (code === null) return;
    this.listedCode = code;
    this.lobbyStub ??= lobbyOf(this.env);
    try {
      if (s && want !== 'none') {
        await this.lobbyStub.update(code, kindOf(s), s.waitSince, want === 'listed', seatsTaken(s));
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
   * the waiting room / the ended game, or the end screen after the creator left is over), close
   * their sockets, wipe storage and alarm; its Guard places (waiting or paused) are freed.
   */
  private async wipe(tell: boolean, why: 'expired' | 'cancelled' = 'expired'): Promise<void> {
    const code = this.state?.code ?? null;
    for (const ws of this.sockets()) {
      try {
        if (tell) ws.send(encode({ t: why }));
        ws.close(why === 'cancelled' ? CLOSE.cancelled : CLOSE.closed, `room ${why}`);
      } catch {
        // already closing
      }
    }
    this.state = null;
    this.graceAt = this.lobbyRetryAt = this.lobbySyncAt = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    await this.syncLobby();
    if (code !== null) await this.doneWaiting(code);
  }

  private async apply(step: Step, tell = true, force = false): Promise<void> {
    if (step.state === null) return this.wipe(tell, step.gone);
    // Nothing changed (illegal flip, repeated again, start from seat 2, ...): no storage write,
    // no alarm reset. `force` (the alarm): a fired alarm is gone, so always set the next one
    // and tell the Lobby what is due (no state write either: review #1 counts Room writes).
    if (step.state === this.state && !step.changed) {
      if (force) {
        await this.syncAlarm();
        await this.syncLobby();
      }
      return;
    }
    const started = this.state?.phase === 'waiting' && step.state.phase !== 'waiting';
    this.state = step.state;
    await this.ctx.storage.put('s', step.state);
    // The room's deadline, or an earlier Lobby retry / restart grace (no write when unchanged).
    await this.syncAlarm();
    if (step.changed) {
      const now = Date.now();
      // Trail: an earlier event first with its own snapshot (e.g. the last `finished`, then
      // the round's `end`), only to seats that are still in the new state.
      if (step.before) {
        for (const seat of SEATS) {
          if (!seatOf(step.state, seat) || !seatOf(step.before.state, seat)) continue;
          const s = snapshot(step.before.state, seat);
          this.send(seat, encode({ t: 'state', s, ev: step.before.ev, now }));
        }
      }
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
    // Start: the creator's waiting places in the Guard count nothing now; they stay paused so
    // the creator's Play again can take them again (review #1/#2).
    if (started) {
      try {
        await guardOf(this.env).roomStarted(step.state.code);
      } catch {
        // The places free themselves after 10 min anyway.
      }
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
    // The Worker checked the look (parseConnectQuery); anything else here = guest.
    const look = parseLook(q.get('look') ?? '');
    const now = Date.now();
    if (op === 'create') {
      if (this.state && !isExpired(this.state, now)) return new Response(null, { status: 409 });
      if (this.state) await this.wipe(true);
      const isPublic = q.get('public') === '1';
      // The Worker checked game and settings (parseConnectQuery); anything else here = the
      // game's defaults (never reached from a browser: the Worker builds this address).
      const g = q.get('game');
      const game = isRoomGame(g) ? g : ROOM_GAMES[0];
      const settings = settingsFromQuery(game, q) ?? ROOM_SETTINGS[game].defaults;
      // The Worker set `limit` only on the local no-limits e2e server.
      const limit = localTrailLimit(q.get('limit') ?? undefined);
      this.state = createRoom(
        code,
        { game, settings } as RoomKind,
        tab,
        now,
        isPublic,
        look,
        limit ?? undefined,
      );
    }
    // Review #2: a countdown whose go alarm never ran: go now, before this socket's snapshot.
    await this.unstick(now);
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
    // Seat 1 keeps the creator's client key from the Worker (internal query, never a browser's).
    const key = q.get('client') ?? '';
    pair[1].serializeAttachment({
      seat: a.seat,
      ...(a.seat === 1 && CLIENT_KEY_RE.test(key) ? { key } : {}),
    } satisfies Attachment);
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

  /** The creator's reopen (Guard + Lobby calls) is in flight: a repeated Play again waits for it. */
  private reopening = false;

  /**
   * Review #2: the go alarm of a countdown did not run (every Cloudflare retry failed): once
   * TRAIL_GO_LATE_MS past goAt, a message or connect runs the alarm's go path (`tick`) itself.
   * goAt moves to the real go time; a playing room never goes twice.
   */
  private async unstick(now: number): Promise<void> {
    const s = this.state;
    const goAt = s?.trail?.goAt ?? null;
    if (!s || s.phase !== 'countdown' || goAt === null || now < goAt + TRAIL_GO_LATE_MS) return;
    await this.apply(tick(reconcile(s, this.connectedSeats(), now), now, this.rng));
  }

  /**
   * Play again from `seat`. Only the creator's Play again that opens the next waiting room takes
   * places (review #1/#2), like a create: the Guard re-takes the creator client's waiting place
   * (and public place) atomically; refused = the room stays ended and only the creator's socket
   * gets `again-slow-down` (not terminal: the socket stays open, nobody else is told). A public
   * room then asks the Lobby for a row in the 30 (`relist`, atomic); full = the room waits off
   * the list (like a private one; its public place is given back), the code still works.
   */
  private async again(ws: WebSocket, seat: Seat, state: RoomState, now: number): Promise<void> {
    const step = playAgain(state, seat, now);
    if (state.phase !== 'ended' || step.state?.phase !== 'waiting') return this.apply(step);
    if (this.reopening) return; // the same Play again twice: the first one decides
    this.reopening = true;
    try {
      await this.reopen(ws, state, now);
    } finally {
      this.reopening = false;
    }
  }

  private async reopen(ws: WebSocket, state: RoomState, now: number): Promise<void> {
    const code = state.code;
    const guard = guardOf(this.env);
    const key = (ws.deserializeAttachment() as Attachment).key ?? null;
    let ok = false;
    try {
      ok = await guard.rewait(code, key, state.public);
    } catch {
      // The Guard cannot be asked: refused (the creator may press again).
    }
    if (!ok) {
      try {
        ws.send(encode({ t: 'again-slow-down' }));
      } catch {
        // closing
      }
      return;
    }
    let offList = false;
    let told: Told | null = null;
    const first = playAgain(state, 1, now).state!;
    if (state.public) {
      try {
        const listing = listingOf(first);
        if (
          listing !== 'none' &&
          (await lobbyOf(this.env).relist(
            code,
            kindOf(first),
            first.waitSince,
            listing === 'listed',
            seatsTaken(first),
          ))
        ) {
          told = lobbyKey(first);
        } else offList = true;
      } catch {
        // Not known whether the row was added: off the list, and the row is removed below.
        offList = true;
        told = 'unknown';
      }
      if (offList) {
        try {
          await guard.offList(code);
        } catch {
          // The public place frees itself after 10 min anyway.
        }
      }
    }
    // The room may have changed while the Guard/Lobby answered (deleted, the creator left).
    const cur = this.state;
    const next = cur && cur.phase === 'ended' ? playAgain(cur, 1, now) : null;
    if (!next?.state || next.state.phase !== 'waiting') {
      if (told !== null) {
        this.listing = told;
        this.listedCode = code;
      }
      if (!cur) {
        await this.syncLobby();
        await this.doneWaiting(code);
      } else {
        try {
          await guard.roomStarted(code); // back to paused (the room is not waiting)
        } catch {
          // frees itself after 10 min
        }
        await this.syncLobby();
      }
      return;
    }
    if (told !== null) {
      this.listing = told;
      this.listedCode = code;
    }
    await this.apply({ ...next, state: { ...next.state, offList } });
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
    // Review #2: a countdown whose go alarm never ran is woken by any later message.
    await this.unstick(Date.now());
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
    else if (m.t === 'settings') await this.apply(setSettings(state, seat, m.settings, now));
    else if (m.t === 'line') await this.apply(sendLine(state, seat, m.line, now));
    else if (m.t === 'start') await this.apply(start(state, seat, this.rng, now));
    else if (m.t === 'again') await this.again(ws, seat, state, now);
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
    if (this.lobbySyncAt !== null && this.lobbySyncAt <= now) this.lobbySyncAt = null;
    if (!this.state) {
      await this.ctx.storage.deleteAll();
      // A deleted room whose `remove` failed: tell the Lobby again (re-arms on failure).
      await this.syncLobby();
      return;
    }
    // reconcile: a creator who did not come back after a restart is away (unlisted); apply
    // (force) sets the next alarm and tells the Lobby again if its last call failed.
    await this.apply(
      tick(reconcile(this.state, this.connectedSeats(), now), now, this.rng),
      true,
      true,
    );
  }
}
