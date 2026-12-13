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
    expect(ALL_GAMES).toHaveLength(26);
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
