// SCRUM-368: wrong-join guard (AC9), create limit, per-socket message limit and the WebSocket
// origin allowlist, as pure helpers. SCRUM-371 (code review): atomic check-and-count, IPv6 /64
// keys, a hard size cap, crypto random codes.

/**
 * Counts attempts per client in memory only (never in storage). `attempt` checks AND counts in
 * one synchronous call, so parallel requests cannot all pass the check before any is counted:
 * at most `limit` attempts per `windowMs` get through, the rest are refused (`slow-down`) until
 * the oldest one is older than the window; a refused attempt is not counted. `refund` takes
 * back the newest attempt (used when a join found a real room: only wrong codes count).
 * `key` is a hash of the client's address, made by the Worker; the address never reaches this
 * class. Memory: at most `maxKeys` clients; expired entries are pruned at most once a second,
 * and when still full the least recently used clients are forgotten (oldest first).
 */
export class SlidingLimiter {
  private readonly hits = new Map<string, number[]>();
  private lastPrune = -Infinity;

  constructor(
    private readonly limit = 20,
    private readonly windowMs = 60_000,
    private readonly maxKeys = 10_000,
  ) {}

  private recent(key: string, now: number): number[] {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }

  /** True when this client must wait (it already used `limit` attempts this window). */
  blocked(key: string, now: number): boolean {
    return this.recent(key, now).length >= this.limit;
  }

  /** Check and count one attempt; false = refused (not counted). */
  attempt(key: string, now: number): boolean {
    const list = this.recent(key, now);
    if (list.length >= this.limit) return false;
    this.hits.delete(key); // re-insert: the Map order is then least recently used first
    this.hits.set(key, [...list, now]);
    this.cap(now);
    return true;
  }

  /** Take back the newest counted attempt (it was not a wrong code after all). */
  refund(key: string): void {
    const list = this.hits.get(key);
    if (!list) return;
    list.pop();
    if (!list.length) this.hits.delete(key);
  }

  private cap(now: number): void {
    if (this.hits.size <= this.maxKeys) return;
    if (now - this.lastPrune >= 1000) this.prune(now);
    // Still too many: forget the least recently used clients.
    for (const key of this.hits.keys()) {
      if (this.hits.size <= this.maxKeys) break;
      this.hits.delete(key);
    }
  }

  /** Forget everything older than the window (keeps memory small). */
  prune(now: number): void {
    this.lastPrune = now;
    for (const key of this.hits.keys()) this.recent(key, now);
  }

  get size(): number {
    return this.hits.size;
  }
}

type WaitingEntry = { code: string | null; until: number; paused?: true };

/**
 * Waiting rooms per client (SCRUM-371 re-review #1), memory only: at most `limit` at a time.
 * `reserve` checks and takes a place in one call (a create in flight already holds one, so
 * parallel creates cannot get past it); `bind` gives it the room's code once the room exists,
 * `cancel` frees it when no room was made, `release` frees it when the room was deleted. A place
 * frees itself `ttlMs` (the 10-minute waiting time) after it was taken, so a lost `release` or a
 * Guard restart never blocks a client for longer. Keys are hashes made by the Worker; at most
 * `maxKeys` clients are kept (the least recently used go first).
 * SCRUM-437 review #1/#2: at Start the place is `pause`d, not dropped: it counts nothing but
 * remembers `code -> client` (same TTL, from the Start) so the creator's Play again can take
 * it again with `rewait` (checking the limit like a create).
 */
export class WaitingRooms {
  private readonly byKey = new Map<string, WaitingEntry[]>();
  /** code -> client key of the room that waits (or is paused) with this code. */
  private readonly owner = new Map<string, string>();

  constructor(
    private readonly limit = 3,
    private readonly ttlMs = 10 * 60_000,
    private readonly maxKeys = 10_000,
  ) {}

  private live(key: string, now: number): WaitingEntry[] {
    const all = this.byKey.get(key) ?? [];
    const list = all.filter((e) => e.until > now);
    for (const e of all) if (e.until <= now && e.code !== null) this.owner.delete(e.code);
    if (list.length) this.byKey.set(key, list);
    else this.byKey.delete(key);
    return list;
  }

  /** Places that count (waiting or a create in flight; paused ones do not). */
  private counted = (list: readonly WaitingEntry[]) => list.filter((e) => !e.paused).length;

  /** Put `list` as the newest client (Map order = least recently used first) and cap the map. */
  private put(key: string, list: WaitingEntry[]): void {
    this.byKey.delete(key);
    this.byKey.set(key, list);
    for (const k of this.byKey.keys()) {
      if (this.byKey.size <= this.maxKeys) break;
      for (const e of this.byKey.get(k) ?? []) if (e.code !== null) this.owner.delete(e.code);
      this.byKey.delete(k);
    }
  }

  /** Take a place for a create; false = this client already has `limit` waiting rooms. */
  reserve(key: string, now: number): boolean {
    const list = this.live(key, now);
    if (this.counted(list) >= this.limit) return false;
    this.put(key, [...list, { code: null, until: now + this.ttlMs }]);
    return true;
  }

  /** The reserved place now waits with `code` (the room exists). */
  bind(key: string, code: string, now: number): void {
    this.release(code); // the code belonged to an older, deleted room
    const entry = this.byKey.get(key)?.find((e) => e.code === null);
    if (!entry) return;
    entry.code = code;
    entry.until = now + this.ttlMs;
    this.owner.set(code, key);
  }

  /** The create made no room: give the reserved place back. */
  cancel(key: string): void {
    const list = this.byKey.get(key);
    const i = list?.findIndex((e) => e.code === null) ?? -1;
    if (!list || i < 0) return;
    list.splice(i, 1);
    if (!list.length) this.byKey.delete(key);
  }

  /** The room with `code` is no longer waiting (joined or deleted). */
  release(code: string): void {
    const key = this.owner.get(code);
    if (key === undefined) return;
    this.owner.delete(code);
    const list = this.byKey.get(key);
    if (!list) return;
    const rest = list.filter((e) => e.code !== code);
    if (rest.length) this.byKey.set(key, rest);
    else this.byKey.delete(key);
  }

  /**
   * The room with `code` started (no longer waiting): its place counts nothing now but is kept
   * (paused, `ttlMs` from now) so `rewait` knows whose room it is. Unknown code: nothing.
   */
  pause(code: string, now: number): void {
    const key = this.owner.get(code);
    const entry = key === undefined ? undefined : this.byKey.get(key)?.find((e) => e.code === code);
    if (!entry) return;
    entry.paused = true;
    entry.until = now + this.ttlMs;
  }

  /**
   * The creator's Play again: the room `code` waits again. Takes the place of the client that
   * owns the paused room (or `key` when it is unknown here, e.g. after a Guard restart) for a
   * fresh `ttlMs`, checking the limit like a create; false = that client already has `limit`
   * waiting rooms (nothing taken). Already waiting = true (nothing more taken). No key at all =
   * true, nothing taken (nothing to count by: only the local no-limits server).
   */
  rewait(code: string, key: string | null, now: number): boolean {
    const old = this.owner.get(code);
    if (old !== undefined) this.live(old, now); // an expired paused place is forgotten here
    const k = this.owner.get(code) ?? key;
    if (k === null) return true;
    const list = this.live(k, now);
    const mine = list.find((e) => e.code === code);
    if (mine && !mine.paused) return true;
    if (this.counted(list) >= this.limit) return false;
    this.put(k, [...list.filter((e) => e !== mine), { code, until: now + this.ttlMs }]);
    this.owner.set(code, k);
    return true;
  }

  get size(): number {
    return this.byKey.size;
  }
}

/** The wrong-join counter (AC9): 20 wrong codes a minute. */
export class WrongJoinLimiter extends SlidingLimiter {}

/**
 * Messages per socket: at most `perSecond` in each 1-second window are handled, the rest are
 * ignored; a socket that goes over the limit in `strikes` windows in a row is closed.
 * Memory only (one small object per open socket).
 */
export class MessageRate {
  private windowStart = -Infinity;
  private count = 0;
  private overStrikes = 0;

  constructor(
    private readonly perSecond = 20,
    private readonly strikes = 3,
  ) {}

  /** 'ok' = handle it, 'drop' = ignore it, 'close' = flooding for a while: close the socket. */
  take(now: number): 'ok' | 'drop' | 'close' {
    if (now - this.windowStart >= 1000) {
      const wasOver = this.count > this.perSecond;
      const consecutive = now - this.windowStart < 2000;
      this.overStrikes = wasOver && consecutive ? this.overStrikes : 0;
      this.windowStart = now;
      this.count = 0;
    }
    this.count++;
    if (this.count <= this.perSecond) return 'ok';
    if (this.count === this.perSecond + 1) this.overStrikes++;
    return this.overStrikes >= this.strikes ? 'close' : 'drop';
  }
}

/**
 * The part of a client address the limits count by: an IPv4 address in full, an IPv6
 * address by its /64 prefix (one home or phone usually gets a whole /64, so rotating the
 * rest must not reset the counters). IPv4-mapped IPv6 counts as the IPv4 address.
 */
export function limiterAddress(ip: string): string {
  const s = ip.trim().toLowerCase();
  if (!s.includes(':')) return s;
  const mapped = /^(?:0{0,4}:){0,5}(?:0{0,4}:)?ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (mapped) return mapped[1];
  const [head, tail = ''] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = s.includes('::') && tail ? tail.split(':') : [];
  const groups = s.includes('::')
    ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t]
    : h;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+/, '') || '0')
    .join(':')}::/64`;
}

export type RoomsEnvName = 'live' | 'preview';

/** Loopback client addresses (local `wrangler dev` sets CF-Connecting-IP from the socket). */
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * SCRUM-368 crfix3: the developer Playwright config's local rooms server runs its parallel test
 * workers from one address (127.0.0.1), so they would share one client's limits and get
 * `slow-down`. True (skip the wrong-join, create and waiting-room limits) ONLY when all three
 * hold: the preview env, the var `ROOMS_LOCAL_NO_LIMITS` exactly '1' (set only by that config's
 * `wrangler dev --var`, never in wrangler.jsonc, so no deployed Worker has it), and a loopback
 * client. A missing address is not loopback (local wrangler dev always sets 127.0.0.1).
 */
export function limitsOff(
  env: { ROOMS_ENV: RoomsEnvName; ROOMS_LOCAL_NO_LIMITS?: string },
  ip: string | null,
): boolean {
  return (
    env.ROOMS_ENV === 'preview' &&
    env.ROOMS_LOCAL_NO_LIMITS === '1' &&
    ip !== null &&
    LOOPBACK.has(ip.trim().toLowerCase())
  );
}

const LIVE_ORIGIN = 'https://bearmatics.pro22.workers.dev';
const PREVIEW_ORIGIN_RE = /^https:\/\/[a-z0-9-]+-bearmatics\.pro22\.workers\.dev$/;
const LOCAL_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:[0-9]{1,5})?$/;

/** Live accepts only the live app; preview accepts branch previews and localhost. */
export function originAllowed(origin: string | null, env: RoomsEnvName): boolean {
  if (!origin) return false;
  if (env === 'live') return origin === LIVE_ORIGIN;
  return PREVIEW_ORIGIN_RE.test(origin) || LOCAL_ORIGIN_RE.test(origin);
}

/** A number in [0, 1) from the system's cryptographic random source (codes, board shuffles). */
export const cryptoRandom = (): number => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

/** A random free-looking code 0000-9999 (the room checks it is not in use). */
export function randomCode(rng: () => number): string {
  return String(Math.min(9999, Math.floor(rng() * 10_000))).padStart(4, '0');
}
