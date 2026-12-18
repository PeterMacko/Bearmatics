// SCRUM-456/457: room settings remembered on this device, one helper for every room game. A new
// room starts with the values the creator chose last here (Q2/Q6). Saved only by the room's
// creator (useDuoState calls `remember` on seat 1's device when its room's settings change); a
// joiner never writes. One localStorage entry per field (JSON values):
//   Pexeso size  `bearmatics-pexeso-size` (new)
//   Pexeso set   `bearmatics-pexeso-cards` (src/logic/cardSet.ts, shared with one-player Pexeso)
//   Trail level  `bearmatics-race-level` (new)
// Missing, unreadable, blocked or unknown values give that field's default; nothing throws.
import { readJson, writeJson } from '../../deviceStore';
import { CARD_SET_KEY, readCardSet, writeCardSet } from '../../logic/cardSet';
import { ROOM_SETTINGS, type RoomGame, type SettingsOf } from './types';

export const PEXESO_SIZE_KEY = 'bearmatics-pexeso-size';
export const RACE_LEVEL_KEY = 'bearmatics-race-level';

type Store = { key: string; read: () => unknown; write: (value: unknown) => void };

const json = (key: string): Store => ({
  key,
  read: () => readJson(() => localStorage, key),
  write: (value) => void writeJson(() => localStorage, key, value),
});

/** Where each field lives (the card set through cardSet.ts, as one-player Pexeso reads it). */
const STORES: { [G in RoomGame]: { [K in keyof SettingsOf<G>]: Store } } = {
  pexeso: {
    size: json(PEXESO_SIZE_KEY),
    set: {
      key: CARD_SET_KEY,
      read: readCardSet,
      write: (value) => writeCardSet(value as SettingsOf<'pexeso'>['set']),
    },
  },
  trail: { level: json(RACE_LEVEL_KEY) },
};

const fieldsOf = (game: RoomGame) => ({
  def: ROOM_SETTINGS[game] as unknown as {
    keys: readonly string[];
    defaults: Record<string, unknown>;
    options: Record<string, readonly unknown[]>;
  },
  stores: STORES[game] as unknown as Record<string, Store>,
});

/** The settings a new room of `game` starts with on this device (per field: stored or default). */
export function readRemembered<G extends RoomGame>(game: G): SettingsOf<G> {
  const { def, stores } = fieldsOf(game);
  const out: Record<string, unknown> = {};
  for (const k of def.keys) {
    const stored = stores[k].read();
    out[k] = def.options[k].includes(stored) ? stored : def.defaults[k];
  }
  return out as SettingsOf<G>;
}

/**
 * Saves the creator's settings (valid fields only; blocked or full storage is ignored). With
 * `previous` (the room's settings before this change), only the fields that differ are written
 * (SCRUM-457 rv-app #5: a size change must not write the room's old set over a newer choice made
 * in one-player Pexeso, which shares that entry).
 */
export function remember<G extends RoomGame>(
  game: G,
  settings: SettingsOf<G>,
  previous?: SettingsOf<G>,
): void {
  const { def, stores } = fieldsOf(game);
  for (const k of def.keys) {
    const value = (settings as Record<string, unknown>)[k];
    if (previous && (previous as Record<string, unknown>)[k] === value) continue;
    if (def.options[k].includes(value)) stores[k].write(value);
  }
}
