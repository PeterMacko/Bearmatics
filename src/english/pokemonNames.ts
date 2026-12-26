// SCRUM-399: Pokémon names (Memory topic, levels 1-2; English engine levels 4-5): one Pokémon picture and 2 or 4 name buttons.
// Pure functions; the random source is passed in (seeded in tests).
import type { AnswerResult } from '../math/engine';
import { pokemonNames } from '../i18n/logic';
import type { PokemonPicture } from '../logic/pexeso';
import { shuffled } from '../../shared/random';
import { isSessionSize } from '../../shared/lessonSizes';
import type { NameLevel } from './levels';
import { familyOf, GROUP_CHARACTERS, type NameGroup } from './nameGroups';

/** Name buttons per question: level 4 = the right name + 1 other, level 5 = + 3 others. */
export const NAME_BUTTONS: Readonly<Record<NameLevel, 2 | 4>> = { 4: 2, 5: 4 };

/** One question: the Pokémon shown and its name buttons (ids) in display order. */
export type NameQuestion = Readonly<{
  level: NameLevel;
  target: PokemonPicture;
  options: readonly PokemonPicture[];
}>;

/** The official name of a Pokémon, the same in both languages (shown on its button). */
export const pokemonName = (id: PokemonPicture): string => pokemonNames[id];

/** Whether `level` is one of the Pokémon names levels. */
const isNameLevel = (level: unknown): level is NameLevel => level === 4 || level === 5;

/**
 * The Pokémon of a session: the first ones of a shuffle of the group, without repeats while the
 * group is large enough (5 and 10 always; 20 in the groups of 20 or more). Favourites at 20 = all
 * 15 shuffled, then 5 different ones from a second shuffle, the first of them never the 15th, so
 * the same Pokémon never comes twice in a row.
 */
function sessionTargets(
  characters: readonly PokemonPicture[],
  size: number,
  rng: () => number,
): PokemonPicture[] {
  const first = shuffled(characters, rng);
  if (size <= first.length) return first.slice(0, size);
  const extra = shuffled(characters, rng).slice(0, size - first.length);
  // The five are distinct, so swapping the first with the second keeps them all apart.
  if (extra[0] === first[first.length - 1]) [extra[0], extra[1]] = [extra[1], extra[0]];
  return [...first, ...extra];
}

/**
 * A Pokémon names session of one group (SCRUM-472): each question's other names are distinct and
 * come with equal chance from the group's characters of other families than the shown Pokémon;
 * the buttons are in random order.
 */
export function generateNameSession(
  level: NameLevel,
  size: number,
  group: NameGroup,
  rng: () => number = Math.random,
): readonly NameQuestion[] {
  if (!isNameLevel(level) || !isSessionSize(size))
    throw new RangeError('Unsupported session settings');
  const characters = GROUP_CHARACTERS[group];
  return sessionTargets(characters, size, rng).map((target) => {
    const others = shuffled(
      characters.filter((id) => familyOf(id) !== familyOf(target)),
      rng,
    ).slice(0, NAME_BUTTONS[level] - 1);
    return { level, target, options: shuffled([target, ...others], rng) };
  });
}

/** An empty choice is not a mistake: it asks the child to pick a name first. */
export function checkName(question: NameQuestion, choice: string): AnswerResult {
  if (!choice) return 'invalid-input';
  return choice === question.target ? 'correct' : 'incorrect';
}
