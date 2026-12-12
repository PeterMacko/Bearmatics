import { describe, expect, test } from 'vitest';
import { COURSE_MENU, courseCards, levelNames } from './courseMenus';
import { engineLevel, MATH_LEVELS, SMALL_MATH_LEVELS } from './courses';
import { copy } from './i18n';
import { LEVEL_AGES } from './levelAges';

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

  test('course cards in their order', () => {
    expect(courseCards(t)).toEqual([
      { id: 'small', title: t.smallCourse, detail: t.smallCourseDetail },
      { id: 'logic', title: t.logicCourse, detail: t.logicCourseDetail },
      { id: 'math', title: t.mathCourse, detail: t.mathCourseDetail },
      { id: 'english', title: t.englishCourse, detail: t.englishCourseDetail },
      { id: 'wordsearch', title: t.searchCourse, detail: t.searchCourseDetail },
    ]);
  });

  test('levelNames of every Bear picks game = the names Bear picks wrote by hand before', () => {
    // The old gameNames (BearPicksScreens.tsx on 37b3638).
    const old = (course: string, shown: number) => {
      const n = shown as 1;
      if (course === 'small') {
        const value = SMALL_MATH_LEVELS.find((l) => l.shown === shown)?.value ?? 0;
        return { course: t.smallCourse, level: t.levels[value] };
      }
      if (course === 'math') return { course: t.mathCourse, level: t.levels[n] };
      if (course === 'logic') return { course: t.logicCourse, level: t.logicLevels[n] };
      if (course === 'english') return { course: t.englishCourse, level: t.englishLevels[n] };
      return { course: t.searchCourse, level: t.searchLevels[n] };
    };
    expect(LEVEL_AGES).toHaveLength(26); // SCRUM-395: + English 4-5
    for (const row of LEVEL_AGES)
      expect(levelNames(t, row.course, row.shown)).toEqual(old(row.course, row.shown));
  });
});

test('engineLevel: the engine level behind a shown maths level', () => {
  expect(SMALL_MATH_LEVELS.map((l) => engineLevel(SMALL_MATH_LEVELS, l.shown))).toEqual([0, 8, 9]);
  expect(engineLevel(MATH_LEVELS, 4)).toBe(4);
  expect(engineLevel(SMALL_MATH_LEVELS, 4)).toBeUndefined();
});
