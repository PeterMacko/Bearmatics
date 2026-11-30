import type { Copy } from './i18n';
import type { Level } from './math/engine';

/** The courses on the course choice (also the course of a lesson's points and play counts). */
export type Course = 'small' | 'logic' | 'math' | 'english' | 'wordsearch';

/** One level in a menu: its value, the number the child sees, its name and optional detail. */
export type MenuLevel<L extends number> = {
  value: L;
  shown: number;
  title: string;
  detail?: string;
};

/** One level in a maths course menu: the engine level and the number the child sees. */
type CourseLevel = { value: Level; shown: number };

/**
 * SCRUM-141: maths is split into two courses. Small maths shows the old level 0 (count the
 * pictures) as its level 1; more Small maths levels are added to this list later. Maths keeps
 * levels 1-7 under their numbers. The engine levels and their rules are unchanged.
 */
export const SMALL_MATH_LEVELS: CourseLevel[] = [
  { value: 0, shown: 1 },
  // SCRUM-156: take away with a picture basket.
  { value: 8, shown: 2 },
  // SCRUM-164: add two dice, results 7-12.
  { value: 9, shown: 3 },
];
export const MATH_LEVELS: CourseLevel[] = ([1, 2, 3, 4, 5, 6, 7] as const).map((value) => ({
  value,
  shown: value,
}));

/** The level number shown to the child for an engine level in a course. */
export function shownLevel(levels: CourseLevel[], level: Level) {
  return levels.find((item) => item.value === level)?.shown ?? level;
}

/** The engine level behind a level number shown in a maths course; undefined when none. */
export function engineLevel(levels: CourseLevel[], shown: number) {
  return levels.find((item) => item.shown === shown)?.value;
}

/** A maths course's levels for the level menu: name and detail line from the copy. */
export function menuLevels(t: Copy, levels: CourseLevel[]): MenuLevel<Level>[] {
  return levels.map(({ value, shown }) => ({
    value,
    shown,
    title: t.levels[value],
    detail: t.details[value],
  }));
}
