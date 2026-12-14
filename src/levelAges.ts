// SCRUM-308: the suggested age range of every game (topic level, SCRUM-403), from-to in years. The menus
// show it as a small badge; the later mode "Bear picks a game" (SCRUM-309) picks games by it.
// Ages are information only: they never hide a level, change points or the saved level choice.

import { MENU_TREE, type Topic } from './menuTree';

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

/**
 * The approved table (Jira SCRUM-308): one row per game, 30 rows, in tree order. SCRUM-423: the ages
 * live with each level in the menu tree (src/menuTree.ts); levelAges.test.tsx pins every row.
 */
export const LEVEL_AGES: readonly AgeRow[] = MENU_TREE.flatMap((subject) =>
  subject.topics.flatMap((topic) =>
    topic.games.map(({ shown, ages: [from, to] }) => ({ topic: topic.id, shown, from, to })),
  ),
);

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
