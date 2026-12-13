import { describe, expect, test } from 'vitest';
import { COURSE_MENU } from './courseMenus';
import { copy } from './i18n';
import { ALL_GAMES, TOPICS, subjectOf, topicLevels } from './menuTree';
import { topicCourse, topicLevelName, topicMenu, topicShown, topicValue } from './topicMenus';

// SCRUM-403 (SCRUM-408): each topic's level menu is a slice of its course's menu, numbered from
// 1, with the 4 approved renames; the radio values (engine/course levels) stay the course's.

describe.each(['en', 'sk'] as const)('%s', (language) => {
  const t = copy[language];

  test('every topic menu shows exactly its levels, numbered from 1, with its course’s values', () => {
    for (const topic of TOPICS) {
      const menu = topicMenu(t, topic);
      expect(
        menu.levels.map((l) => l.shown),
        topic,
      ).toEqual([...topicLevels(topic)]);
      for (const level of menu.levels) {
        expect(topicValue(topic, level.shown), topic).toBe(level.value);
        expect(topicShown(topic, level.value), topic).toBe(level.shown);
      }
      expect(menu.heading).toEqual({
        eyebrow: t.tree.subjects[subjectOf(topic)].name,
        title: t.tree.topics[topic].name,
        intro: t.tree.topics[topic].line,
      });
      // Start, radio names and classes stay the course's (DOM, tests).
      const base = COURSE_MENU[topicCourse(topic)](t);
      expect(menu.startLabel).toBe(base.startLabel);
      expect(menu.levelName).toBe(base.levelName);
      expect(menu.className).toBe(base.className);
    }
  });

  test('level names: today’s names, except the 4 approved renames', () => {
    const renamed = new Map<string, string>([
      ['what-comes-next:1', t.tree.levels['what-comes-next'][1]],
      ['matching-pairs:1', t.tree.levels['matching-pairs'][1]],
      ['matching-pairs:2', t.tree.levels['matching-pairs'][2]],
      ['matching-pairs:3', t.tree.levels['matching-pairs'][3]],
      ['pokemon-names:1', t.tree.levels['pokemon-names'][1]],
      ['pokemon-names:2', t.tree.levels['pokemon-names'][2]],
    ]);
    expect(ALL_GAMES).toHaveLength(30);
    for (const g of ALL_GAMES) {
      const course = COURSE_MENU[g.course](t);
      const today = course.levels.find((l) => l.shown === g.courseLevel)!;
      const menu = topicMenu(t, g.topic).levels.find((l) => l.shown === g.shown)!;
      const key = `${g.topic}:${g.shown}`;
      expect(menu.value, key).toBe(today.value);
      expect(menu.title, key).toBe(renamed.get(key) ?? today.title);
      expect(topicLevelName(t, g.topic, g.shown), key).toBe(menu.title);
      expect(menu.detail, key).toBe(
        g.topic === 'matching-pairs' ? t.tree.details['matching-pairs'] : today.detail,
      );
    }
  });
});

test('the renamed names verbatim', () => {
  const names = (
    language: 'en' | 'sk',
    topic: 'what-comes-next' | 'matching-pairs' | 'pokemon-names',
  ) => topicMenu(copy[language], topic).levels.map((l) => `${l.title}|${l.detail ?? ''}`);
  expect(names('en', 'what-comes-next')[0]).toBe(
    'Taking turns|Two pictures take turns: pick the next one',
  );
  expect(names('sk', 'what-comes-next')[0]).toBe(
    'Striedanie|Dva obrázky sa striedajú: vyber ďalší',
  );
  expect(names('en', 'matching-pairs')).toEqual([
    '6 pictures|Turn two cards and find the pairs',
    '10 pictures|Turn two cards and find the pairs',
    '15 pictures|Turn two cards and find the pairs',
  ]);
  expect(names('sk', 'matching-pairs')).toEqual([
    '6 obrázkov|Otoč dve karty a nájdi dvojice',
    '10 obrázkov|Otoč dve karty a nájdi dvojice',
    '15 obrázkov|Otoč dve karty a nájdi dvojice',
  ]);
  expect(names('en', 'pokemon-names')).toEqual(['2 names|', '4 names|']);
  expect(names('sk', 'pokemon-names')).toEqual(['2 mená|', '4 mená|']);
});

test('Number trail: levels 1-4 = Logic 9-12, named and detailed from the Logic copy (SCRUM-413)', () => {
  const menu = (language: 'en' | 'sk') =>
    topicMenu(copy[language], 'number-trail').levels.map(
      (l) => `${l.shown}=${l.value} ${l.title}|${l.detail}`,
    );
  expect(menu('en')).toEqual([
    '1=9 4×4|Small board',
    '2=10 4×4 with walls|Small board',
    '3=11 6×6|Big board',
    '4=12 6×6 with walls|Big board',
  ]);
  expect(menu('sk')).toEqual([
    '1=9 4×4|Malá tabuľa',
    '2=10 4×4 so stenami|Malá tabuľa',
    '3=11 6×6|Veľká tabuľa',
    '4=12 6×6 so stenami|Veľká tabuľa',
  ]);
  const heading = topicMenu(copy.en, 'number-trail').heading;
  expect(heading).toEqual({
    eyebrow: 'Logic',
    title: 'Number trail',
    intro: 'Draw one line through the numbers',
  });
  expect(topicMenu(copy.sk, 'number-trail').heading.title).toBe('Číselná cestička');
  // One puzzle per lesson: no count and no Cards choice (SCRUM-413 choice 1).
  const logic = topicMenu(copy.en, 'number-trail');
  expect([9, 10, 11, 12].map((l) => logic.withoutSize?.(l))).toEqual([true, true, true, true]);
  expect([9, 10, 11, 12].map((l) => logic.withCards?.(l))).toEqual([false, false, false, false]);
  expect([6, 7, 8].map((l) => logic.withCards?.(l))).toEqual([true, true, true]);
});

test('Small maths keeps its engine levels 0/8/9 behind levels 1-3', () => {
  expect(topicMenu(copy.en, 'small-maths').levels.map((l) => [l.shown, l.value])).toEqual([
    [1, 0],
    [2, 8],
    [3, 9],
  ]);
  expect(topicMenu(copy.en, 'multiply-divide').levels.map((l) => [l.shown, l.value])).toEqual([
    [1, 6],
    [2, 7],
  ]);
  expect(topicShown('honey-hunt', 3)).toBeUndefined();
  expect(topicValue('honey-hunt', 3)).toBeUndefined();
});
