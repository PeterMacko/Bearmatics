// SCRUM-202: daily points multipliers per level. Playing the same easy level again and again
// on one day gives fewer points; the first play of the day of the harder levels (Add & subtract
// 4-5, Multiply & divide, Small maths 3, Words 3, Pokémon names 2) gives more. The rows below are the whole configuration
// (code only, no settings screen).
import type { Topic } from '../menuTree';

/** Allowed multipliers: whole points, half, quarter, one and a half. */
export type Multiplier = 1 | 0.5 | 0.25 | 1.5;

export type MultiplierRow = {
  /** SCRUM-403: the topic of the menu tree (src/menuTree.ts). */
  topic: Topic;
  /** Levels as SHOWN to children in that topic's menu, both ends included. */
  levels: readonly [from: number, to: number];
  /** Play of the day (1 = first), both ends included; `to` null = no end. */
  plays: readonly [from: number, to: number | null];
  multiplier: Multiplier;
};

/** Plays 3-4 give half points, play 5 and later a quarter (the easy levels of a topic). */
const repeated = (topic: Topic, from: number, to: number): MultiplierRow[] => [
  { topic, levels: [from, to], plays: [3, 4], multiplier: 0.5 },
  { topic, levels: [from, to], plays: [5, null], multiplier: 0.25 },
];

/** Harder levels: the first play of the day gives one and a half times the points, then x1. */
const bonus = (topic: Topic, from: number, to: number): MultiplierRow => ({
  topic,
  levels: [from, to],
  plays: [1, 1],
  multiplier: 1.5,
});

/**
 * The table (Jira SCRUM-202; Peter's revision: main's Maths levels 4-7, now Add & subtract 4-5
 * and Multiply & divide 1-2, all get the first-play bonus and are never reduced). Anything
 * without a row is x1 (Honey hunt and What comes next?,
 * SCRUM-262; Word search, SCRUM-241). SCRUM-324: Matching pairs gets the repeat penalty only.
 * SCRUM-403: keyed by topic + shown level, same multipliers for every game as before
 * (multipliers.test.tsx maps every old course row).
 */
export const MULTIPLIER_ROWS: readonly MultiplierRow[] = [
  ...repeated('small-maths', 1, 2),
  ...repeated('add-subtract', 1, 3),
  ...repeated('words', 1, 2),
  ...repeated('pokemon-names', 1, 1), // SCRUM-395: 2 names
  ...repeated('matching-pairs', 1, 3), // SCRUM-324
  ...repeated('number-trail', 1, 4), // SCRUM-413
  bonus('small-maths', 3, 3),
  bonus('add-subtract', 4, 5),
  bonus('multiply-divide', 1, 2),
  bonus('words', 3, 3),
  bonus('pokemon-names', 2, 2), // SCRUM-395: 4 names
];

/**
 * The multiplier for one play: `play` is its number that day (1 for the first), i.e. the
 * count of earlier saved plays of this topic and level today plus one.
 */
export function multiplierFor(
  topic: Topic,
  level: number,
  play: number,
  rows: readonly MultiplierRow[] = MULTIPLIER_ROWS,
): Multiplier {
  const row = rows.find(
    (r) =>
      r.topic === topic &&
      level >= r.levels[0] &&
      level <= r.levels[1] &&
      play >= r.plays[0] &&
      (r.plays[1] === null || play <= r.plays[1]),
  );
  return row ? row.multiplier : 1;
}

/**
 * The lesson's points: first-try answers times the multiplier, rounded up, in whole numbers
 * (multipliers as quarters, so no floating point: ceil(firstTry * q / 4)). 0 stays 0.
 */
export function multipliedPoints(firstTry: number, multiplier: Multiplier): number {
  const quarters = Math.round(multiplier * 4);
  return Math.ceil((firstTry * quarters) / 4);
}

/**
 * SCRUM-309: a lesson played in "Bear picks a game" gives one and a half times the table's
 * points: ceil(firstTry * q * 3 / 8) with q the table multiplier in quarters (integers only,
 * one rounding at the end). The table multiplier still applies (x1.5 bonus, half, quarter).
 */
export function bearPicksPoints(firstTry: number, multiplier: Multiplier): number {
  const quarters = Math.round(multiplier * 4);
  return Math.ceil((firstTry * quarters * 3) / 8);
}

/** The lesson's points: the table's, and x1.5 more in "Bear picks a game" (SCRUM-309). */
export function lessonPoints(firstTry: number, multiplier: Multiplier, bearPicks: boolean) {
  return bearPicks ? bearPicksPoints(firstTry, multiplier) : multipliedPoints(firstTry, multiplier);
}

/** Names of the multipliers other than x1, for copy keys and CSS classes. */
type MultiplierName = 'half' | 'quarter' | 'bonus';

export function multiplierName(multiplier: Exclude<Multiplier, 1>): MultiplierName {
  return multiplier === 0.5 ? 'half' : multiplier === 0.25 ? 'quarter' : 'bonus';
}
