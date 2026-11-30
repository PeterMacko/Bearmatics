// SCRUM-368: wrong-join guard (AC9) and the WebSocket origin allowlist, as pure helpers.

/**
 * Counts wrong join codes per client in memory only (never in storage). A client with
 * `limit` wrong codes in the last `windowMs` is refused (`slow-down`) until the oldest one
 * is older than the window; a refused attempt is not counted again. `key` is a hash of the
 * client's address, made by the Worker; the address itself never reaches this class.
 */
export class WrongJoinLimiter {
  private readonly hits = new Map<string, number[]>();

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

  /** True when this client must wait (it already had `limit` wrong codes this minute). */
  blocked(key: string, now: number): boolean {
    return this.recent(key, now).length >= this.limit;
  }

  /** Record one wrong code (unknown, finished or expired room). */
  wrong(key: string, now: number): void {
    if (this.hits.size >= this.maxKeys) this.prune(now);
    this.hits.set(key, [...this.recent(key, now), now]);
  }

  /** Forget everything older than the window (keeps memory small). */
  prune(now: number): void {
    for (const key of this.hits.keys()) this.recent(key, now);
  }

  get size(): number {
    return this.hits.size;
  }
}

export type RoomsEnvName = 'live' | 'preview';

const LIVE_ORIGIN = 'https://bearmatics.pro22.workers.dev';
const PREVIEW_ORIGIN_RE = /^https:\/\/[a-z0-9-]+-bearmatics\.pro22\.workers\.dev$/;
const LOCAL_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:[0-9]{1,5})?$/;

/** Live accepts only the live app; preview accepts branch previews and localhost. */
export function originAllowed(origin: string | null, env: RoomsEnvName): boolean {
  if (!origin) return false;
  if (env === 'live') return origin === LIVE_ORIGIN;
  return PREVIEW_ORIGIN_RE.test(origin) || LOCAL_ORIGIN_RE.test(origin);
}

/** A random free-looking code 0000-9999 (the room checks it is not in use). */
export function randomCode(rng: () => number): string {
  return String(Math.min(9999, Math.floor(rng() * 10_000))).padStart(4, '0');
}
