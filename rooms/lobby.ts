// SCRUM-429: the one `Lobby` Durable Object (`idFromName('lobby')`): the public games that wait
// for players, pushed live to every open hub over a hibernating WebSocket (`/lobby?v=5`).
// Storage holds per public room ONLY its code, game (Pexeso size + card set, or the Trail race
// level; protocol 6), since when it waits, how many
// seats are taken (protocol 5) and whether it is shown now (its creator is connected and a seat
// is free), plus one random salt for socket tags (a random secret,
// not about any player). No addresses, tab ids or anything else; sockets carry a tag with a
// salted hash of the client's limiter address (Cloudflare keeps tags with the socket, never in
// our storage). The code logs nothing (Cloudflare request logs: see wrangler.jsonc).
import { DurableObject } from 'cloudflare:workers';
import {
  CLOSE,
  encode,
  encodeLobby,
  LOBBY_MAX_SHOWN,
  PUBLIC_WAITING_TOTAL,
  ROOM_SEATS,
  ROOM_WAIT_MS,
  isLobbyPlayers,
  isRoomSize,
  lobbyRow,
  type LobbyGame,
  type RoomKind,
} from '../shared/roomsProtocol';
import { isPexesoSet } from '../src/logic/pexeso';
import { isTrailLevel } from '../src/logic/numberTrail';
import type { Env } from './index';

/** One stored public room (protocol 6 shape; older rows are dropped on load). */
export type LobbyEntry = Readonly<{
  code: string;
  /** What it plays: Pexeso size + card set, or the Trail race level (protocol 6). */
  kind: RoomKind;
  /** When its current waiting room opened (creation, or the creator's Play again). */
  since: number;
  /** Seats taken (1-4). */
  players: number;
  /** Shown in the list now: still waiting, the creator's socket is connected, a seat is free. */
  listed: boolean;
}>;

const isKind = (x: unknown): x is RoomKind => {
  if (typeof x !== 'object' || x === null) return false;
  const k = x as Record<string, unknown>;
  if (k.game === 'pexeso') return isRoomSize(k.size) && isPexesoSet(k.set);
  return k.game === 'trail' && typeof k.level === 'number' && isTrailLevel(k.level);
};
/** Same row content (no write/push when a Room reports what the Lobby already has). */
const kindKey = (k: RoomKind) => (k.game === 'pexeso' ? `p:${k.size}:${k.set}` : `t:${k.level}`);

const isEntry = (x: unknown): x is LobbyEntry => {
  if (typeof x !== 'object' || x === null) return false;
  const e = x as Record<string, unknown>;
  return (
    typeof e.code === 'string' &&
    isKind(e.kind) &&
    typeof e.since === 'number' &&
    Number.isInteger(e.players) &&
    (e.players as number) >= 1 &&
    (e.players as number) <= ROOM_SEATS &&
    typeof e.listed === 'boolean'
  );
};

/** A lost Room notification cannot keep a row longer than this after its wait began. */
export const LOBBY_PURGE_MS = ROOM_WAIT_MS + 5000;
/** A code that was listed this recently: a `from=list` join that finds no game is not a wrong code. */
export const LOBBY_SEEN_MS = 2 * 60_000;
/** A create's place in the total (reserve -> release) frees itself after this (a lost release). */
export const LOBBY_RESERVE_MS = 60_000;
/** Open hub sockets per client / in total; one more is refused (`slow-down`). A class or family
 * behind one IPv4 shares one client (SCRUM-426 review #2: 10 was too few); the total protects
 * the Lobby. */
export const LOBBY_SOCKETS_PER_CLIENT = 50;
export const LOBBY_SOCKETS_TOTAL = 2000;
/**
 * Internal headers from the Worker (never from a browser: the Worker builds the request). The
 * address header carries the client's limiter address (IPv4, or an IPv6 /64) only for this call:
 * the Lobby turns it into a salted hash for the socket tag at once and never stores it.
 */
export const LOBBY_ADDRESS_HEADER = 'x-lobby-addr';
export const LOBBY_FREE_HEADER = 'x-lobby-free';
/** Storage key of the random salt for socket tags (a random secret, not about any player). */
export const LOBBY_SALT_KEY = 'salt';
/** A Room whose Lobby call failed tells the Lobby again after this (Room alarm). */
export const ROOM_LOBBY_RETRY_MS = 5000;
/**
 * A restarted Room (deploy, eviction) that is listed per storage but has no creator socket waits
 * this long for the creator to reconnect, then unlists itself (Room alarm).
 */
export const ROOM_RESTART_GRACE_MS = 30_000;
/**
 * SCRUM-444 review #1: a public trail room's level-only change reaches the Lobby no sooner than
 * this after the last such call (Room alarm; several changes meanwhile = one call with the
 * latest level). Every other change (players, listed/unlisted, Start, Play again) goes at once.
 */
export const ROOM_LEVEL_SYNC_MS = 1000;

/**
 * A restarted (deployed, evicted) Room is only constructed again when something wakes it, so its
 * restart grace never starts while its creator stays away (QA L3, SCRUM-432). At its start the
 * Lobby therefore asks every row that is listed then (at most LOBBY_CHECK_MAX) this much later,
 * once, to check itself against its live sockets (`Room.check`): a creator who did not come back
 * by then is unlisted. Longer than the Room's own grace, so a reconnecting creator always wins.
 */
export const LOBBY_RESTART_CHECK_MS = 35_000;
/** At most this many rooms are checked per Lobby start (the public total). */
export const LOBBY_CHECK_MAX = PUBLIC_WAITING_TOTAL;

const OPEN = 1;
const KEY = 'g';
const SEEN_MAX = 2000;

/** Only the kind's own keys are kept (an RPC argument could carry more). */
const copyKind = (k: RoomKind): RoomKind =>
  k.game === 'pexeso'
    ? { game: 'pexeso', size: k.size, set: k.set }
    : { game: 'trail', level: k.level };

const byAge = (a: LobbyEntry, b: LobbyEntry) =>
  a.since - b.since || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

/**
 * The list hubs see: listed rooms with a free seat, longest waiting first, at most
 * LOBBY_MAX_SHOWN; a row is exactly code, game, size + set or level, and players (1-3).
 */
export function shownGames(entries: readonly LobbyEntry[]): LobbyGame[] {
  const shown: LobbyGame[] = [];
  for (const e of [...entries].sort(byAge)) {
    if (!e.listed || !isLobbyPlayers(e.players)) continue;
    shown.push(lobbyRow(e.code, e.kind, e.players));
    if (shown.length === LOBBY_MAX_SHOWN) break;
  }
  return shown;
}

export class Lobby extends DurableObject<Env> {
  private games: LobbyEntry[] = [];
  /** Times of creates in flight (memory only). */
  private reserved: number[] = [];
  /** code -> when it was last listed (memory only; for listed joins that find no game). */
  private readonly seen = new Map<string, number>();
  /** The last list sent to hubs (nothing is sent when it would be the same). */
  private lastSent = encodeLobby([]);
  /** The alarm as set now (null = none). */
  private alarmAt: number | null = null;
  /** The socket-tag salt (from storage, made on the first hub; see `tagOf`). */
  private salt: Promise<Uint8Array> | null = null;
  /** QA L3: when the rooms listed at this start check themselves (memory; null = none due). */
  private checkAt: number | null = null;
  /** Their codes; a room that told the Lobby something since then is dropped (it is awake). */
  private readonly checkCodes = new Set<string>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('hb', 'hb-ok'));
    void ctx.blockConcurrencyWhile(async () => {
      // Rows stored by protocol 4 (no seat count) or 5 (no game kind) are dropped (their rooms are deleted on wake);
      // the next save writes the list without them.
      const stored = await ctx.storage.get<unknown>(KEY);
      this.games = (Array.isArray(stored) ? stored.filter(isEntry) : []).sort(byAge);
      this.alarmAt = (await ctx.storage.getAlarm()) ?? null;
      // Hubs connected before a restart got this list last.
      this.lastSent = encodeLobby(shownGames(this.games));
      // QA L3: a listed room whose creator never comes back after a restart is never woken;
      // ask each one to check itself a little later (one alarm, nothing else stored). A
      // restart drops every hub socket; a wake-up from hibernation keeps them (nothing
      // restarted: no check). The Lobby also starts again for its own alarm, so an alarm that
      // is not the purge time is a check still due: keep it (never push it further out).
      const listed = this.games.filter((g) => g.listed).slice(0, LOBBY_CHECK_MAX);
      const pending = this.alarmAt !== null && this.alarmAt !== this.purgeAt();
      if (listed.length && (pending || this.ctx.getWebSockets().length === 0)) {
        for (const e of listed) this.checkCodes.add(e.code);
        this.checkAt = pending ? this.alarmAt : Date.now() + LOBBY_RESTART_CHECK_MS;
        await this.syncAlarm();
      }
    });
  }

  private sockets(tag?: string): WebSocket[] {
    return this.ctx.getWebSockets(tag).filter((ws) => ws.readyState === OPEN);
  }

  /**
   * The socket tag for a client address: SHA-256 of a random 32-byte salt + the address,
   * shortened. The salt is made once and kept in storage, so tags stay the same after a Lobby
   * restart (the per-client cap still counts hibernated sockets) but cannot be reversed by
   * hashing all IPv4 addresses (SCRUM-426 review #7).
   */
  private async tagOf(address: string): Promise<string> {
    // One promise, so parallel first hubs cannot make two salts (a failed load is tried again).
    this.salt ??= this.loadSalt().catch((e: unknown) => {
      this.salt = null;
      throw e;
    });
    const salt = await this.salt;
    const addr = new TextEncoder().encode(address);
    const data = new Uint8Array(salt.length + addr.length);
    data.set(salt);
    data.set(addr, salt.length);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  /** The stored salt, or a new random one (stored once, kept for good). */
  private async loadSalt(): Promise<Uint8Array> {
    let hex = await this.ctx.storage.get<string>(LOBBY_SALT_KEY);
    if (typeof hex !== 'string' || !/^[0-9a-f]{64}$/.test(hex)) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      await this.ctx.storage.put(LOBBY_SALT_KEY, hex);
    }
    return new Uint8Array(hex.match(/../g)!.map((h) => parseInt(h, 16)));
  }

  /** A hub connects (the Worker checked origin and version and set the internal headers). */
  async fetch(req: Request): Promise<Response> {
    const address = req.headers.get(LOBBY_ADDRESS_HEADER) ?? '';
    const free = req.headers.get(LOBBY_FREE_HEADER) === '1';
    const pair = new WebSocketPair();
    const tag = `c:${await this.tagOf(address)}`;
    const full =
      this.sockets().length >= LOBBY_SOCKETS_TOTAL ||
      (!free && this.sockets(tag).length >= LOBBY_SOCKETS_PER_CLIENT);
    if (full) {
      pair[1].accept();
      pair[1].send(encode({ t: 'slow-down' }));
      pair[1].close(CLOSE.slowDown, 'slow-down');
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    this.ctx.acceptWebSocket(pair[1], [tag]);
    pair[1].send(encodeLobby(shownGames(this.games)));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  /** Hubs send nothing but the auto-answered `hb`: anything else is closed as `bad`. */
  async webSocketMessage(ws: WebSocket): Promise<void> {
    try {
      ws.send(encode({ t: 'bad' }));
      ws.close(CLOSE.bad, 'bad');
    } catch {
      // already closing
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye');
    } catch {
      // already closed
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws, 1011);
  }

  /**
   * A public create wants a place in the total (every public room still waiting, connected or
   * not, plus creates in flight). Checks and counts in one call; false = `slow-down`.
   */
  reserve(): boolean {
    const now = Date.now();
    this.reserved = this.reserved.filter((t) => now - t < LOBBY_RESERVE_MS);
    if (this.reserved.length + this.games.length >= PUBLIC_WAITING_TOTAL) return false;
    this.reserved.push(now);
    return true;
  }

  /** The create finished (its room, if any, is in `games` by now): free the reserved place. */
  release(): void {
    this.reserved.shift();
  }

  /**
   * SCRUM-437 review #1: the creator's Play again reopens the public room `code`. Checks that
   * the total has room (games + creates in flight < PUBLIC_WAITING_TOTAL, this room's own row
   * not counted) and adds its row, in one call (no await before the row is in `games`); false =
   * full, nothing added (the room then waits off the list).
   */
  async relist(
    code: string,
    kind: RoomKind,
    since: number,
    listed: boolean,
    players: number,
  ): Promise<boolean> {
    const now = Date.now();
    this.reserved = this.reserved.filter((t) => now - t < LOBBY_RESERVE_MS);
    const others = this.games.filter((e) => e.code !== code).length;
    if (others + this.reserved.length >= PUBLIC_WAITING_TOTAL) return false;
    await this.update(code, kind, since, listed, players);
    return true;
  }

  /**
   * The Room reports a waiting public room: listed (creator connected, a seat free) or not,
   * since when it waits, how many seats are taken and what it plays (protocol 6: a trail
   * room's level change in the waiting room updates the row). No write when nothing changed.
   */
  async update(
    code: string,
    kind: RoomKind,
    since: number,
    listed: boolean,
    players: number,
  ): Promise<void> {
    const now = Date.now();
    this.checkCodes.delete(code); // the room is awake and tells us itself
    const old = this.games.find((e) => e.code === code);
    if (
      old &&
      kindKey(old.kind) === kindKey(kind) &&
      old.since === since &&
      old.listed === listed &&
      old.players === players
    )
      return;
    if (old?.listed || listed) this.seen.set(code, now);
    const entry: LobbyEntry = { code, kind: copyKind(kind), since, listed, players };
    await this.save([...this.games.filter((e) => e.code !== code), entry]);
  }

  /** The room stopped waiting (joined, left, expired, deleted). */
  async remove(code: string): Promise<void> {
    this.checkCodes.delete(code);
    const old = this.games.find((e) => e.code === code);
    if (!old) return;
    if (old.listed) this.seen.set(code, Date.now());
    await this.save(this.games.filter((e) => e.code !== code));
  }

  /** Was `code` listed now or within LOBBY_SEEN_MS (a listed join that found no game)? */
  wasListed(code: string): boolean {
    const now = Date.now();
    if (this.games.some((e) => e.code === code && e.listed)) return true;
    this.pruneSeen(now);
    const t = this.seen.get(code);
    return t !== undefined && now - t < LOBBY_SEEN_MS;
  }

  /** Purge rows a lost notification left behind; QA L3: rooms listed at the start check themselves. */
  async alarm(): Promise<void> {
    this.alarmAt = null; // a fired alarm is gone
    if (this.checkAt !== null && this.checkAt <= Date.now()) {
      this.checkAt = null;
      await this.checkRooms();
    }
    const now = Date.now();
    const keep = this.games.filter((e) => e.since + LOBBY_PURGE_MS > now);
    for (const e of this.games) if (e.listed && !keep.includes(e)) this.seen.set(e.code, now);
    if (keep.length !== this.games.length) await this.save(keep);
    else await this.syncAlarm();
  }

  /**
   * QA L3: one `check` call per room still listed since the start (in parallel, at most
   * LOBBY_CHECK_MAX). The Room reconciles with its live sockets and tells the Lobby itself as
   * usual (unlisted when its creator's socket is gone); its answer also fixes the row here when
   * that call got lost, and removes a row whose room is gone. A failed check changes nothing
   * (the purge after the wait still ends the row). No write when nothing changed.
   */
  private async checkRooms(): Promise<void> {
    const codes = [...this.checkCodes].filter((c) =>
      this.games.some((e) => e.code === c && e.listed),
    );
    this.checkCodes.clear();
    const answers = await Promise.allSettled(
      codes.map(async (code) => {
        const listing = await this.env.ROOM.get(this.env.ROOM.idFromName(code)).check();
        return { code, listing };
      }),
    );
    for (const a of answers) {
      if (a.status !== 'fulfilled') continue;
      const { code, listing } = a.value;
      const e = this.games.find((g) => g.code === code);
      if (!e) continue;
      if (listing === 'none') await this.remove(code);
      else if (listing === 'unlisted' && e.listed)
        await this.update(code, e.kind, e.since, false, e.players);
    }
  }

  private pruneSeen(now: number): void {
    for (const [code, t] of this.seen) if (now - t >= LOBBY_SEEN_MS) this.seen.delete(code);
    for (const code of this.seen.keys()) {
      if (this.seen.size <= SEEN_MAX) break;
      this.seen.delete(code);
    }
  }

  /** Store the new list (only called when something changed), set the alarm, tell hubs. */
  private async save(next: LobbyEntry[]): Promise<void> {
    this.games = [...next].sort(byAge);
    this.pruneSeen(Date.now());
    // Hubs first (no delay for the 2 s promise), then storage.
    this.broadcast();
    if (this.games.length) await this.ctx.storage.put(KEY, this.games);
    else await this.ctx.storage.delete(KEY);
    await this.syncAlarm();
  }

  /** The earliest purge of a stored row (null: no rows). */
  private purgeAt(): number | null {
    return this.games.length ? Math.min(...this.games.map((e) => e.since + LOBBY_PURGE_MS)) : null;
  }

  private async syncAlarm(): Promise<void> {
    const purge = this.purgeAt();
    const want =
      this.checkAt === null ? purge : purge === null ? this.checkAt : Math.min(purge, this.checkAt);
    if (want === this.alarmAt) return;
    this.alarmAt = want;
    if (want === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(want);
  }

  /** Send the full list to every hub, only when the shown list changed. */
  private broadcast(): void {
    const text = encodeLobby(shownGames(this.games));
    if (text === this.lastSent) return;
    this.lastSent = text;
    for (const ws of this.sockets()) {
      try {
        ws.send(text);
      } catch {
        // closing; its close handler cleans up
      }
    }
  }
}
