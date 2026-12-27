import { describe, expect, test } from 'vitest';
import { COURSE_MENU } from './courseMenus';
import { engineLevel, MATH_LEVELS, SMALL_MATH_LEVELS } from './courses';
import { copy } from './i18n';

// SCRUM-335 RF-13: the course registry behind the five level menus, the course choice cards and
// Bear picks' game names.

describe.each(['en', 'sk'] as const)('%s', (language) => {
  const t = copy[language];

  test('the static menu props of every course (DOM-visible differences kept)', () => {
    const shape = Object.fromEntries(
      Object.entries(COURSE_MENU).map(([course, menu]) => {
        const { levels, withoutSize, withCards, withGroups, ...rest } = menu(t) as ReturnType<
          typeof COURSE_MENU.logic
        >;
        return [
          course,
          {
            ...rest,
            levels: levels.length,
            withoutSize: !!withoutSize,
            withCards: !!withCards,
            withGroups: !!withGroups,
          },
        ];
      }),
    );
    expect(shape).toEqual({
      small: {
        startLabel: t.start,
        levels: 3,
        withoutSize: false,
        withCards: false,
        withGroups: false,
      },
      math: {
        startLabel: t.start,
        levels: 7,
        withoutSize: false,
        withCards: false,
        withGroups: false,
      },
      logic: {
        className: 'selection logic-home',
        startLabel: t.logicStart,
        startType: 'button',
        levelName: 'logic-level',
        sizeName: 'logic-size',
        levels: 12, // SCRUM-413: + Number trail 9-12
        withoutSize: true,
        withCards: true,
        withGroups: false,
      },
      english: {
        className: 'selection english-home',
        startLabel: t.englishStart,
        startType: 'button',
        levelName: 'english-level',
        sizeName: 'english-size',
        levels: 5, // SCRUM-395: + Pokémon names 4-5
        withoutSize: false,
        withCards: false,
        withGroups: true,
      },
      wordsearch: {
        className: 'selection wordsearch-home',
        startLabel: t.searchStart,
        startType: 'button',
        levelName: 'search-level',
        sizeName: 'search-size',
        levels: 3,
        withoutSize: false,
        withCards: false,
        withGroups: false,
      },
    });
  });

  test('the level lists: value, shown number, name and detail (English has no detail)', () => {
    expect(COURSE_MENU.logic(t).levels).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({
        value: n,
        shown: n,
        title: t.logicLevels[n as 1],
        detail: t.logicDetails[n as 1],
      })),
    );
    expect(COURSE_MENU.english(t).levels).toEqual(
      [1, 2, 3, 4, 5].map((n) => ({ value: n, shown: n, title: t.englishLevels[n as 1] })),
    );
    expect(COURSE_MENU.wordsearch(t).levels).toEqual(
      [1, 2, 3].map((n) => ({
        value: n,
        shown: n,
        title: t.searchLevels[n as 1],
        detail: t.searchDetails[n as 1],
      })),
    );
    expect(COURSE_MENU.small(t).levels.map((l) => [l.value, l.shown, l.title])).toEqual([
      [0, 1, t.levels[0]],
      [8, 2, t.levels[8]],
      [9, 3, t.levels[9]],
    ]);
    expect(COURSE_MENU.math(t).levels.map((l) => l.value)).toEqual(MATH_LEVELS.map((l) => l.value));
    expect(COURSE_MENU.logic(t).withoutSize!(6)).toBe(true);
    expect(COURSE_MENU.logic(t).withoutSize!(5)).toBe(false);
    // SCRUM-413: Number trail has no count and no Cards choice.
    expect(COURSE_MENU.logic(t).withoutSize!(9)).toBe(true);
    expect(COURSE_MENU.logic(t).withCards!(9)).toBe(false);
    expect(COURSE_MENU.logic(t).withCards!(6)).toBe(true);
    // SCRUM-472: only the Pokémon names levels have the Characters choice.
    expect(([1, 2, 3, 4, 5] as const).filter((n) => COURSE_MENU.english(t).withGroups!(n))).toEqual(
      [4, 5],
    );
  });
});

test('engineLevel: the engine level behind a shown maths level', () => {
  expect(SMALL_MATH_LEVELS.map((l) => engineLevel(SMALL_MATH_LEVELS, l.shown))).toEqual([0, 8, 9]);
  expect(engineLevel(MATH_LEVELS, 4)).toBe(4);
  expect(engineLevel(SMALL_MATH_LEVELS, 4)).toBeUndefined();
});
