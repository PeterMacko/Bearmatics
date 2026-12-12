import { MATH_LEVELS, menuLevels, SMALL_MATH_LEVELS, type Course, type MenuLevel } from './courses';
import { ENGLISH_LEVELS, type EnglishLevel } from './english/levels';
import type { Copy } from './i18n';
import { LOGIC_MENU_LEVELS, type LogicMenuLevel } from './logic/levels';
import { isPexesoLevel, type PexesoSet } from './logic/pexeso';
import type { Level } from './math/engine';
import { SEARCH_LEVELS, type SearchLevel } from './wordsearch/grid';

/**
 * The course registry: what each course's level menu shows apart from its state (App adds the
 * chosen level and count, the handlers and the next-play multipliers). The per-course
 * differences are visible in the DOM and stay: class, radio names, the start button's type.
 */
export type CourseMenu<L extends number> = {
  /** SCRUM-308: the course, for each level's suggested age (src/levelAges.ts) and multiplier. */
  course: Course;
  className?: string;
  heading: { eyebrow: string; title: string; intro: string };
  levels: readonly MenuLevel<L>[];
  startLabel: string;
  /** The Logic, English and Word search start buttons have type="button"; maths ones none. */
  startType?: 'button';
  /** `name` of the level radios (default `level`). */
  levelName?: string;
  /** `name` of the exercise-count radios (default `size`). */
  sizeName?: string;
  /**
   * Levels without an exercise count (Pexeso). A method, not a function property: method
   * parameters are bivariant, so a `CourseMenu<LogicMenuLevel>` is still a `CourseMenu<number>`
   * (the registry's `satisfies` and `levelNames`).
   */
  withoutSize?(level: L): boolean;
};

/**
 * What a level menu shows and does besides its course's registry entry (each course's hook gives
 * one). `onLevelChange` is a method for the reason `withoutSize` is one: App holds every course's
 * state as a `MenuState<number>`.
 */
export type MenuState<L extends number> = {
  level: L;
  size: number;
  onLevelChange(level: L): void;
  onSizeChange: (size: number) => void;
  onStart: () => void;
  /**
   * SCRUM-390: the Pexeso card set (Logic only). On levels without a count the menu shows the
   * Cards choice in the count's place; `onClose` runs when the menu closes (it forgets the
   * in-menu choice, so the next opening shows the remembered set from its first render).
   */
  cardSets?: CardSetsState;
};

/** The Cards choice of a level menu: the shown set, a change, and the menu closing. */
export type CardSetsState = {
  value: PexesoSet;
  onChange: (set: PexesoSet) => void;
  onClose: () => void;
};

/** A course's menu state from its level and count states and its start. */
export const menuState = <L extends number>(s: {
  level: L;
  setLevel: (level: L) => void;
  size: number;
  setSize: (size: number) => void;
  start: () => void;
}): MenuState<L> => ({
  level: s.level,
  size: s.size,
  onLevelChange: s.setLevel,
  onSizeChange: s.setSize,
  onStart: s.start,
});

export const COURSE_MENU = {
  small: (t: Copy): CourseMenu<Level> => ({
    course: 'small',
    levels: menuLevels(t, SMALL_MATH_LEVELS),
    heading: { eyebrow: t.smallTrail, title: t.smallChoose, intro: t.smallIntro },
    startLabel: t.start,
  }),
  math: (t: Copy): CourseMenu<Level> => ({
    course: 'math',
    levels: menuLevels(t, MATH_LEVELS),
    heading: { eyebrow: t.trail, title: t.choose, intro: t.intro },
    startLabel: t.start,
  }),
  logic: (t: Copy): CourseMenu<LogicMenuLevel> => ({
    course: 'logic',
    className: 'selection logic-home',
    levels: LOGIC_MENU_LEVELS.map((value) => ({
      value,
      shown: value,
      title: t.logicLevels[value],
      detail: t.logicDetails[value],
    })),
    heading: { eyebrow: t.logicTrail, title: t.logicChoose, intro: t.logicIntro },
    startLabel: t.logicStart,
    startType: 'button',
    levelName: 'logic-level',
    sizeName: 'logic-size',
    withoutSize: isPexesoLevel,
  }),
  english: (t: Copy): CourseMenu<EnglishLevel> => ({
    course: 'english',
    className: 'selection english-home',
    heading: { eyebrow: t.englishTrail, title: t.englishChoose, intro: t.englishIntro },
    levels: ENGLISH_LEVELS.map((n) => ({ value: n, shown: n, title: t.englishLevels[n] })),
    levelName: 'english-level',
    sizeName: 'english-size',
    startLabel: t.englishStart,
    startType: 'button',
  }),
  wordsearch: (t: Copy): CourseMenu<SearchLevel> => ({
    course: 'wordsearch',
    className: 'selection wordsearch-home',
    levels: SEARCH_LEVELS.map((value) => ({
      value,
      shown: value,
      title: t.searchLevels[value],
      detail: t.searchDetails[value],
    })),
    heading: { eyebrow: t.searchTrail, title: t.searchChoose, intro: t.searchIntro },
    startLabel: t.searchStart,
    startType: 'button',
    levelName: 'search-level',
    sizeName: 'search-size',
  }),
} as const satisfies Record<Course, (t: Copy) => CourseMenu<number>>;

/** The course choice's cards in order: each course's name and one line about it. */
export const courseCards = (t: Copy): { id: Course; title: string; detail: string }[] => [
  { id: 'small', title: t.smallCourse, detail: t.smallCourseDetail },
  { id: 'logic', title: t.logicCourse, detail: t.logicCourseDetail },
  { id: 'math', title: t.mathCourse, detail: t.mathCourseDetail },
  { id: 'english', title: t.englishCourse, detail: t.englishCourseDetail },
  { id: 'wordsearch', title: t.searchCourse, detail: t.searchCourseDetail },
];

/** A course's name and the name of one of its levels (by the number its menu shows). */
export function levelNames(t: Copy, course: Course, shown: number) {
  const menu: CourseMenu<number> = COURSE_MENU[course](t);
  return {
    course: courseCards(t).find((card) => card.id === course)?.title ?? '',
    level: menu.levels.find((l) => l.shown === shown)?.title ?? '',
  };
}
