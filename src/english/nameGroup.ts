// SCRUM-472: the character group of the Pokémon names game is remembered on this device: one
// localStorage entry holding the JSON string "favourites", "jungle" or "mewtwo" (never sent).
// Missing, unreadable, blocked or unknown = Favourites; a refused write is ignored.
import { readJson, writeJson } from '../deviceStore';
import { isNameGroup, type NameGroup } from './nameGroups';

export const NAME_GROUP_KEY = 'bearmatics-names-group';

/** The group chosen last on this device ('favourites' when none or unreadable). */
export function readNameGroup(): NameGroup {
  const stored = readJson(() => localStorage, NAME_GROUP_KEY);
  return isNameGroup(stored) ? stored : 'favourites';
}

/** Remembers the choice; full or blocked storage keeps it only for this visit (no error). */
export function writeNameGroup(group: NameGroup): void {
  writeJson(() => localStorage, NAME_GROUP_KEY, group);
}
