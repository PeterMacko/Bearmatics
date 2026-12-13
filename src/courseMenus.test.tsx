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
        const { levels, withoutSize, ...rest } = menu(t) as ReturnType<typeof COURSE_MENU.logic>;
        return [course, { ...rest, levels: levels.length, withoutSize: !!withoutSize }];
      }),
    );
    expect(shape).toEqual({
      small: {
        course: 'small',
        heading: { eyebrow: t.smallTrail, title: t.smallChoose, intro: t.smallIntro },
        startLabel: t.start,
        levels: 3,
        withoutSize: false,
      },
      math: {
        course: 'math',
        heading: { eyebrow: t.trail, title: t.choose, intro: t.intro },
        startLabel: t.start,
        levels: 7,
        withoutSize: false,
      },
      logic: {
        course: 'logic',
        className: 'selection logic-home',
        heading: { eyebrow: t.logicTrail, title: t.logicChoose, intro: t.logicIntro },
        startLabel: t.logicStart,
        startType: 'button',
        levelName: 'logic-level',
        sizeName: 'logic-size',
        levels: 8,
        withoutSize: true,
      },
      english: {
        course: 'english',
        className: 'selection english-home',
        heading: { eyebrow: t.englishTrail, title: t.englishChoose, intro: t.englishIntro },
        startLabel: t.englishStart,
        startType: 'button',
        levelName: 'english-level',
        sizeName: 'english-size',
        levels: 5, // SCRUM-395: + Pokémon names 4-5
        withoutSize: false,
      },
      wordsearch: {
        course: 'wordsearch',
        className: 'selection wordsearch-home',
        heading: { eyebrow: t.searchTrail, title: t.searchChoose, intro: t.searchIntro },
        startLabel: t.searchStart,
        startType: 'button',
        levelName: 'search-level',
        sizeName: 'search-size',
        levels: 3,
        withoutSize: false,
      },
    });
  });

  test('the level lists: value, shown number, name and detail (English has no detail)', () => {
    expect(COURSE_MENU.logic(t).levels).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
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
  });
});

test('engineLevel: the engine level behind a shown maths level', () => {
  expect(SMALL_MATH_LEVELS.map((l) => engineLevel(SMALL_MATH_LEVELS, l.shown))).toEqual([0, 8, 9]);
  expect(engineLevel(MATH_LEVELS, 4)).toBe(4);
  expect(engineLevel(SMALL_MATH_LEVELS, 4)).toBeUndefined();
});
