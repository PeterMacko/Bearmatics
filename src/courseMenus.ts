import { MATH_LEVELS, menuLevels, SMALL_MATH_LEVELS, type Course, type MenuLevel } from './courses';
import { ENGLISH_LEVELS, isNameLevel, type EnglishLevel } from './english/levels';
import type { NameGroup } from './english/nameGroups';
import type { Copy } from './i18n';
import { isOneGameLevel, LOGIC_MENU_LEVELS, type LogicMenuLevel } from './logic/levels';
import { isPexesoLevel, type PexesoSet } from './logic/pexeso';
import type { Level } from './math/engine';
import { SEARCH_LEVELS, type SearchLevel } from './wordsearch/grid';

/**
 * The course registry: what each course's level menu shows apart from its state (App adds the
 * chosen level and count, the handlers and the next-play multipliers). The per-course
 * differences are visible in the DOM and stay: class, radio names, the start button's type.
 */
export type CourseMenu<L extends number> = {
  className?: string;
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
  /**
   * SCRUM-413: levels without a count that show the Cards choice in its place (Pexeso; Number
   * trail has neither). A method for the reason `withoutSize` is one.
   */
  withCards?(level: L): boolean;
  /**
   * SCRUM-472: levels that show the Characters choice above the exercise count (Pokémon names).
   * A method for the reason `withoutSize` is one.
   */
  withGroups?(level: L): boolean;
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
  cardSets?: MenuChoice<PexesoSet>;
  /** SCRUM-472: the character group of the Pokémon names (English only), as `cardSets`. */
  nameGroups?: MenuChoice<NameGroup>;
};

/** A remembered choice of a level menu: the shown value, a change, and the menu closing. */
export type MenuChoice<T> = {
  value: T;
  onChange: (value: T) => void;
  onClose: () => void;
};

/**
 * The exercise count every level menu shows first (each course's starting count; SCRUM-408: also
 * a topic's count the first time its menu opens).
 */
export const FIRST_SIZE = 10;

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
    levels: menuLevels(t, SMALL_MATH_LEVELS),
    startLabel: t.start,
  }),
  math: (t: Copy): CourseMenu<Level> => ({
    levels: menuLevels(t, MATH_LEVELS),
    startLabel: t.start,
  }),
  logic: (t: Copy): CourseMenu<LogicMenuLevel> => ({
    className: 'selection logic-home',
    levels: LOGIC_MENU_LEVELS.map((value) => ({
      value,
      shown: value,
      title: t.logicLevels[value],
      detail: t.logicDetails[value],
    })),
    startLabel: t.logicStart,
    startType: 'button',
    levelName: 'logic-level',
    sizeName: 'logic-size',
    withoutSize: isOneGameLevel,
    withCards: isPexesoLevel,
  }),
  english: (t: Copy): CourseMenu<EnglishLevel> => ({
    className: 'selection english-home',
    levels: ENGLISH_LEVELS.map((n) => ({ value: n, shown: n, title: t.englishLevels[n] })),
    levelName: 'english-level',
    sizeName: 'english-size',
    startLabel: t.englishStart,
    startType: 'button',
    withGroups: isNameLevel,
  }),
  wordsearch: (t: Copy): CourseMenu<SearchLevel> => ({
    className: 'selection wordsearch-home',
    levels: SEARCH_LEVELS.map((value) => ({
      value,
      shown: value,
      title: t.searchLevels[value],
      detail: t.searchDetails[value],
    })),
    startLabel: t.searchStart,
    startType: 'button',
    levelName: 'search-level',
    sizeName: 'search-size',
  }),
} as const satisfies Record<Course, (t: Copy) => CourseMenu<number>>;
