// SCRUM-456 (protocol 7): the room-settings definitions of every game with friends. This is the
// ONLY place that knows each game's setting fields; the rooms protocol, the rooms server and the
// app all use it. Every helper below works over a definition's `keys` / `options` (one code
// path for every game): a future game adds one entry to ROOM_SETTINGS and nothing else here.
// Texts (list row, read-only line) are app-side, not here.
import { PEXESO_SETS, type PexesoSet } from '../src/logic/pexeso';
import { TRAIL_LEVELS, type TrailLevel } from '../src/logic/numberTrail';

/** The game kinds a room can play (fixed at create). */
export const ROOM_GAMES = ['pexeso', 'trail'] as const;
export type RoomGame = (typeof ROOM_GAMES)[number];
export const isRoomGame = (x: unknown): x is RoomGame => ROOM_GAMES.includes(x as RoomGame);

/** Pexeso: pictures (pairs) on the board. */
export const ROOM_SIZES = [6, 10, 15] as const;
export type RoomSize = (typeof ROOM_SIZES)[number];
export const isRoomSize = (n: unknown): n is RoomSize => ROOM_SIZES.includes(n as RoomSize);

export type PexesoSettings = Readonly<{ size: RoomSize; set: PexesoSet }>;
export type TrailSettings = Readonly<{ level: TrailLevel }>;
/**
 * Each game's settings type (rv-server #3a: a map, so a game added to ROOM_GAMES without an
 * entry here is a compile error instead of silently getting another game's type).
 */
type SettingsByGame = { pexeso: PexesoSettings; trail: TrailSettings };
export type SettingsOf<G extends RoomGame> = SettingsByGame[G];
export type RoomSettings = PexesoSettings | TrailSettings;

export type GameSettingsDef<S> = Readonly<{
  /** Exact keys, in wire order. */
  keys: readonly (keyof S & string)[];
  /** A new room's settings when nothing else is known. */
  defaults: S;
  /** Allowed values per field, in display order. */
  options: Readonly<{ [K in keyof S]: readonly S[K][] }>;
  /** A plain object with exactly `keys`, every value one of its `options`. */
  isValid: (x: unknown) => x is S;
  equal: (a: S, b: S) => boolean;
  /** Create address pairs (same names and format as protocol 6: size, set, level). */
  toQuery: (s: S) => [string, string][];
  /**
   * Each key exactly once, its value exactly as `toQuery` writes one of the options (numbers:
   * decimal, no leading zero or sign); null = bad.
   */
  fromQuery: (q: URLSearchParams) => S | null;
}>;

type Value = string | number;

const isPlainObject = (x: unknown): x is Record<string, unknown> => {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x) as unknown;
  return proto === Object.prototype || proto === null;
};

/** One definition from its keys, defaults and options; every helper is the same for every game. */
function defineSettings<S extends Readonly<Record<string, Value>>>(
  keys: readonly (keyof S & string)[],
  defaults: S,
  options: Readonly<{ [K in keyof S]: readonly S[K][] }>,
): GameSettingsDef<S> {
  const allowed = (k: keyof S & string, v: unknown) =>
    (options[k] as readonly unknown[]).some((o) => o === v);
  const isValid = (x: unknown): x is S => {
    if (!isPlainObject(x)) return false;
    const own = Object.keys(x);
    return own.length === keys.length && keys.every((k) => Object.hasOwn(x, k) && allowed(k, x[k]));
  };
  return Object.freeze({
    keys,
    defaults,
    options,
    isValid,
    equal: (a: S, b: S) => keys.every((k) => a[k] === b[k]),
    toQuery: (s: S) => keys.map((k): [string, string] => [k, String(s[k])]),
    fromQuery: (q: URLSearchParams) => {
      const out: Record<string, Value> = {};
      for (const k of keys) {
        const raw = q.getAll(k);
        if (raw.length !== 1) return null;
        const v = (options[k] as readonly Value[]).find((o) => String(o) === raw[0]);
        if (v === undefined) return null;
        out[k] = v;
      }
      return out as unknown as S;
    },
  });
}

export const ROOM_SETTINGS: Readonly<{ [G in RoomGame]: GameSettingsDef<SettingsOf<G>> }> =
  Object.freeze({
    pexeso: defineSettings<PexesoSettings>(
      ['size', 'set'],
      { size: 6, set: 'classic' },
      { size: ROOM_SIZES, set: PEXESO_SETS },
    ),
    trail: defineSettings<TrailSettings>(['level'], { level: 9 }, { level: TRAIL_LEVELS }),
  });

/** A definition without its game's type (the dispatch helpers below never branch on game). */
type AnyDef = GameSettingsDef<Readonly<Record<string, Value>>>;
const defOf = (game: RoomGame): AnyDef => ROOM_SETTINGS[game] as unknown as AnyDef;

export const settingsValid = (game: RoomGame, x: unknown): x is RoomSettings =>
  defOf(game).isValid(x);

/**
 * rv-server #2: `x` when it is valid settings of `game`, else the game's defaults (a caller
 * holding a plain `RoomGame` can pass the other game's settings past the types; the server
 * would answer `bad`).
 */
export const settingsOrDefaults = <G extends RoomGame>(game: G, x: unknown): SettingsOf<G> =>
  settingsValid(game, x) ? (x as SettingsOf<G>) : ROOM_SETTINGS[game].defaults;

export const settingsEqual = (game: RoomGame, a: RoomSettings, b: RoomSettings): boolean =>
  defOf(game).equal(a, b);

/** Addition: the create address pairs of `game`'s settings. */
export const settingsToQuery = (game: RoomGame, s: RoomSettings): [string, string][] =>
  defOf(game).toQuery(s);

/** Addition: `game`'s settings from a create address (null = bad). */
export const settingsFromQuery = (game: RoomGame, q: URLSearchParams): RoomSettings | null =>
  defOf(game).fromQuery(q) as RoomSettings | null;

/**
 * Addition: a fresh object with exactly `game`'s keys in wire order (an RPC argument or a parsed
 * message could carry more; what is stored and sent has only these).
 */
export const settingsCopy = <S extends RoomSettings>(game: RoomGame, s: S): S => {
  const src = s as unknown as Readonly<Record<string, Value>>;
  return Object.fromEntries(defOf(game).keys.map((k) => [k, src[k]])) as unknown as S;
};

/** Addition: the keys of every OTHER game's settings (a create carrying one of them = bad). */
export const foreignSettingKeys = (game: RoomGame): string[] => {
  const own = new Set<string>(defOf(game).keys);
  return ROOM_GAMES.flatMap((g) => (g === game ? [] : defOf(g).keys)).filter((k) => !own.has(k));
};
