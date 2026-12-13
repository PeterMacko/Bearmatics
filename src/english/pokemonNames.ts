// SCRUM-399: Pokémon names (Memory topic, levels 1-2; English engine levels 4-5): one Pokémon picture and 2 or 4 name buttons.
// Pure functions; the random source is passed in (seeded in tests).
import type { AnswerResult } from '../math/engine';
import { pokemonNames } from '../i18n/logic';
import { POKEMON_PICTURES, type PokemonPicture } from '../logic/pexeso';
import { shuffled } from '../../shared/random';
import { isSessionSize } from '../../shared/lessonSizes';
import type { NameLevel } from './levels';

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
 * The Pokémon of a session: 5 or 10 = the first ones of a shuffle (no repeats); 20 = all 15
 * shuffled, then 5 different ones from a second shuffle, the first of them never the 15th, so
 * the same Pokémon never comes twice in a row.
 */
function sessionTargets(size: number, rng: () => number): PokemonPicture[] {
  const first = shuffled(POKEMON_PICTURES, rng);
  if (size <= first.length) return first.slice(0, size);
  const extra = shuffled(POKEMON_PICTURES, rng).slice(0, size - first.length);
  // The five are distinct, so swapping the first with the second keeps them all apart.
  if (extra[0] === first[first.length - 1]) [extra[0], extra[1]] = [extra[1], extra[0]];
  return [...first, ...extra];
}

/**
 * A Pokémon names session: each question's other names are distinct, never the shown Pokémon,
 * and come with equal chance from the other 14; the buttons are in random order.
 */
export function generateNameSession(
  level: NameLevel,
  size: number,
  rng: () => number = Math.random,
): readonly NameQuestion[] {
  if (!isNameLevel(level) || !isSessionSize(size))
    throw new RangeError('Unsupported session settings');
  return sessionTargets(size, rng).map((target) => {
    const others = shuffled(
      POKEMON_PICTURES.filter((id) => id !== target),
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
