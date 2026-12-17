// SCRUM-456: the room settings types and rules the app uses. PLACEHOLDER of helper 1's
// `shared/roomSettings.ts` (same names and shapes) until that file lands; then this module only
// re-exports it, so app code keeps importing from here.
import type { PexesoSet } from '../../logic/pexeso';
import type { TrailLevel } from '../../logic/numberTrail';

export type RoomGame = 'pexeso' | 'trail';
export type PexesoSettings = { size: 6 | 10 | 15; set: PexesoSet };
export type TrailSettings = { level: TrailLevel };
export type SettingsOf<G extends RoomGame> = G extends 'pexeso' ? PexesoSettings : TrailSettings;
export type RoomSettings = PexesoSettings | TrailSettings;

type Def<S> = {
  keys: readonly (keyof S & string)[];
  defaults: S;
  /** Allowed values per field, in display order. */
  options: { readonly [K in keyof S]: readonly S[K][] };
};

export const ROOM_SETTINGS: { [G in RoomGame]: Def<SettingsOf<G>> } = {
  pexeso: {
    keys: ['size', 'set'],
    defaults: { size: 6, set: 'classic' },
    options: { size: [6, 10, 15], set: ['classic', 'pokemon'] },
  },
  trail: {
    keys: ['level'],
    defaults: { level: 9 },
    options: { level: [9, 10, 11, 12] },
  },
};

const fieldsOf = (game: RoomGame) => ROOM_SETTINGS[game] as unknown as Def<Record<string, unknown>>;

/** Exactly the game's keys, each an allowed value. */
export function settingsValid(game: RoomGame, x: unknown): boolean {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const def = fieldsOf(game);
  const own = Object.keys(x);
  if (own.length !== def.keys.length) return false;
  return def.keys.every((k) => def.options[k].includes((x as Record<string, unknown>)[k]));
}

export function settingsEqual(game: RoomGame, a: object, b: object): boolean {
  return fieldsOf(game).keys.every(
    (k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k],
  );
}
