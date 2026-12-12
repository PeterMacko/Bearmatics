// SCRUM-386: the Pexeso card set (Classic or Pokémon) is remembered on this device: one
// localStorage entry holding the JSON string "classic" or "pokemon". Only a game with a friend
// sends the chosen set (Start, to the rooms server, which keeps it with that room).
// Missing, unreadable, blocked or unknown = Classic; a refused write is ignored.
import { readJson, writeJson } from '../deviceStore';
import { isPexesoSet, type PexesoSet } from './pexeso';

export const CARD_SET_KEY = 'bearmatics-pexeso-cards';

/** The card set chosen last on this device ('classic' when none or unreadable). */
export function readCardSet(): PexesoSet {
  const stored = readJson(() => localStorage, CARD_SET_KEY);
  return isPexesoSet(stored) ? stored : 'classic';
}

/** Remembers the choice; full or blocked storage keeps it only for this visit (no error). */
export function writeCardSet(set: PexesoSet): void {
  writeJson(() => localStorage, CARD_SET_KEY, set);
}
