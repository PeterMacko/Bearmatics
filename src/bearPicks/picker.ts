// SCRUM-309 "Bear picks a game": the bear picks a random game that suits the child's age.
// Pure functions; the random source is passed in (seeded in tests).

import { pickOne } from '../../shared/random';
import { LEVEL_AGES, type AgeRow } from '../levelAges';
import { sameTopicGame, subjectOf, SUBJECTS, TOPICS, type TopicGame } from '../menuTree';

/** SCRUM-403: one game = one topic level of the menu tree (topic + level as shown there). */
export type Game = TopicGame;

export const sameGame = sameTopicGame;

/** Every game whose age range contains `age` (9 = "9 and older"), in table order. */
export function gamesForAge(age: number, rows: readonly AgeRow[] = LEVEL_AGES): Game[] {
  return rows
    .filter((r) => age >= r.from && age <= r.to)
    .map((r) => ({ topic: r.topic, shown: r.shown }));
}

/**
 * The next game: the pool is the age's games minus `exclude` (the last played game and the one
 * just turned down with "Choose another"). Removed BEFORE anything is chosen: a topic whose only
 * game is excluded has no chance at all (its subject's other topics share the subject's chance),
 * and a subject with no game left has none either. Then (SCRUM-403) one subject with equal chance
 * among the subjects left, one of its topics left with equal chance, then one of that topic's
 * levels left with equal chance (3 rng values, in that order). Null only when nothing is left.
 */
export function pickGame(
  age: number,
  exclude: readonly (Game | null | undefined)[],
  rng: () => number,
  rows: readonly AgeRow[] = LEVEL_AGES,
): Game | null {
  const pool = gamesForAge(age, rows).filter((g) => !exclude.some((x) => sameGame(g, x)));
  if (pool.length === 0) return null;
  // Subjects and topics in tree order, levels by number: a seeded pick does not depend on the
  // table's row order.
  const subjects = SUBJECTS.filter((s) => pool.some((g) => subjectOf(g.topic) === s));
  const subject = pickOne(subjects, rng);
  const topics = TOPICS.filter((t) => subjectOf(t) === subject && pool.some((g) => g.topic === t));
  const topic = pickOne(topics, rng);
  const levels = pool.filter((g) => g.topic === topic).sort((a, b) => a.shown - b.shown);
  return pickOne(levels, rng);
}

/**
 * "Choose another": never the game on screen; the last played game stays out too, unless
 * that leaves nothing (then only the game on screen is excluded).
 */
export function pickAnother(
  age: number,
  shownGame: Game,
  lastPlayed: Game | null,
  rng: () => number,
  rows: readonly AgeRow[] = LEVEL_AGES,
): Game | null {
  return pickGame(age, [shownGame, lastPlayed], rng, rows) ?? pickGame(age, [shownGame], rng, rows);
}
