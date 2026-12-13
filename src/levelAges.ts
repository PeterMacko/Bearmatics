// SCRUM-308: the suggested age range of every game (topic level, SCRUM-403), from-to in years. The menus
// show it as a small badge; the later mode "Bear picks a game" (SCRUM-309) picks games by it.
// Ages are information only: they never hide a level, change points or the saved level choice.

import type { Topic } from './menuTree';

/** The app's youngest and oldest age; 9 means "9 and older". */
export const MIN_AGE = 5;
export const MAX_AGE = 9;

export type AgeRow = {
  /** SCRUM-403: the topic of the menu tree (src/menuTree.ts). */
  topic: Topic;
  /** The level as SHOWN in that topic's menu (same key as the multiplier rows). */
  shown: number;
  from: number;
  to: number;
};

type AgeRange = { from: number; to: number };

const row = (topic: Topic, shown: number, from: number, to: number): AgeRow => ({
  topic,
  shown,
  from,
  to,
});

/**
 * The approved table (Jira SCRUM-308): one row per game, 30 rows (SCRUM-324: Pexeso; SCRUM-395:
 * Pokémon names; SCRUM-413: Number trail). SCRUM-403: keyed by topic + shown level, same values as before (the table
 * test in levelAges.test.tsx maps every old course row to its row here).
 */
export const LEVEL_AGES: readonly AgeRow[] = [
  row('small-maths', 1, 5, 6), // Count the pictures
  row('small-maths', 2, 5, 7), // Take away
  row('small-maths', 3, 5, 7), // Up to 12
  row('add-subtract', 1, 6, 7), // Hello, addition!
  row('add-subtract', 2, 6, 8), // First steps
  row('add-subtract', 3, 7, 8), // Find the result
  row('add-subtract', 4, 7, 9), // Find the missing number
  row('add-subtract', 5, 8, 9), // Big number adventure
  row('multiply-divide', 1, 8, 9), // Equal groups
  row('multiply-divide', 2, 8, 9), // Multiply & share
  row('honey-hunt', 1, 5, 7), // Bear goes to the honey
  row('honey-hunt', 2, 5, 9), // Around the stones
  row('what-comes-next', 1, 5, 6), // Taking turns (old Logic 3 "What comes next?")
  row('what-comes-next', 2, 5, 7), // What is missing?
  row('what-comes-next', 3, 5, 8), // Growing and turning
  row('word-search', 1, 5, 9), // Find the words
  row('word-search', 2, 7, 9), // Listen and find
  row('word-search', 3, 8, 9), // All directions
  row('number-trail', 1, 5, 6), // 4×4 (SCRUM-413)
  row('number-trail', 2, 5, 7), // 4×4 with walls
  row('number-trail', 3, 5, 8), // 6×6
  row('number-trail', 4, 6, 9), // 6×6 with walls (9 = 9+)
  row('matching-pairs', 1, 5, 9), // 6 pictures (SCRUM-324)
  row('matching-pairs', 2, 5, 9), // 10 pictures
  row('matching-pairs', 3, 5, 9), // 15 pictures
  row('pokemon-names', 1, 5, 7), // 2 names (SCRUM-395)
  row('pokemon-names', 2, 5, 8), // 4 names
  row('words', 1, 5, 9), // Listen and choose
  row('words', 2, 5, 9), // Listen and choose: similar-sounding words
  row('words', 3, 8, 9), // Listen and write
];

/** The age range of a game (topic + level as shown); undefined when the table has no row. */
export function ageRange(
  topic: Topic,
  shown: number,
  rows: readonly AgeRow[] = LEVEL_AGES,
): AgeRange | undefined {
  const found = rows.find((r) => r.topic === topic && r.shown === shown);
  return found && { from: found.from, to: found.to };
}

/** SCRUM-403: a topic's ages, from the youngest to the oldest age of its levels. */
export function topicAges(
  topic: Topic,
  rows: readonly AgeRow[] = LEVEL_AGES,
): AgeRange | undefined {
  const found = rows.filter((r) => r.topic === topic);
  if (found.length === 0) return undefined;
  return {
    from: Math.min(...found.map((r) => r.from)),
    to: Math.max(...found.map((r) => r.to)),
  };
}
