import { expect, test } from 'vitest';
import { MATH_LEVELS, SMALL_MATH_LEVELS } from './courses';
import { ENGLISH_LEVELS } from './english/levels';
import { LEVEL_AGES, MAX_AGE, MIN_AGE, ageRange, topicAges } from './levelAges';
import { LOGIC_LEVELS } from './logic/bearPath';
import { TRAIL_LEVELS } from './logic/numberTrail';
import { PATTERN_LEVELS } from './logic/patterns';
import { PEXESO_LEVELS } from './logic/pexeso';
import { topicGame, TOPICS } from './menuTree';
import type { Course } from './courses';
import { SEARCH_LEVELS } from './wordsearch/grid';

// SCRUM-308: one age row per menu level. The menu levels come from the menus' own sources
// (not a copy of the table), so a new level without an age fails here. SCRUM-403: the rows are
// keyed by the level's game in the menu tree.
const MENU_LEVELS: Record<Course, readonly number[]> = {
  small: SMALL_MATH_LEVELS.map((l) => l.shown),
  math: MATH_LEVELS.map((l) => l.shown),
  logic: [...LOGIC_LEVELS, ...PATTERN_LEVELS, ...PEXESO_LEVELS, ...TRAIL_LEVELS],
  english: ENGLISH_LEVELS,
  wordsearch: SEARCH_LEVELS,
};
const menu = Object.entries(MENU_LEVELS).flatMap(([course, levels]) =>
  levels.map((level) => ({ course, level, game: topicGame(course as Course, level) })),
);

// SCRUM-324: 24 with Logic 6-8 (Pexeso); SCRUM-395: 26 with English 4-5 (Pokémon names);
// SCRUM-413: 30 with Logic 9-12 (Number trail).
test('all 30 menu levels have exactly one age row, from <= to, both within 5-9', () => {
  expect(menu).toHaveLength(30);
  for (const { course, level, game } of menu) {
    expect(game, `${course} ${level}`).toBeDefined();
    const rows = LEVEL_AGES.filter((r) => r.topic === game!.topic && r.shown === game!.shown);
    expect(rows, `${course} ${level}`).toHaveLength(1);
    const [{ from, to }] = rows;
    expect(from).toBeLessThanOrEqual(to);
    expect(from).toBeGreaterThanOrEqual(MIN_AGE);
    expect(to).toBeLessThanOrEqual(MAX_AGE);
  }
  // No row for a level that is not in a menu.
  expect(LEVEL_AGES).toHaveLength(menu.length);
  expect([MIN_AGE, MAX_AGE]).toEqual([5, 9]);
});

test('the table is the approved one (Jira SCRUM-308/324/395/413), keyed by topic (SCRUM-403)', () => {
  const text = LEVEL_AGES.map((r) => `${r.topic} ${r.shown}: ${r.from}-${r.to}`);
  expect(text).toEqual([
    'small-maths 1: 5-6',
    'small-maths 2: 5-7',
    'small-maths 3: 5-7',
    'add-subtract 1: 6-7',
    'add-subtract 2: 6-8',
    'add-subtract 3: 7-8',
    'add-subtract 4: 7-9',
    'add-subtract 5: 8-9',
    'multiply-divide 1: 8-9',
    'multiply-divide 2: 8-9',
    'honey-hunt 1: 5-7',
    'honey-hunt 2: 5-9',
    'what-comes-next 1: 5-6',
    'what-comes-next 2: 5-7',
    'what-comes-next 3: 5-8',
    'word-search 1: 5-9',
    'word-search 2: 7-9',
    'word-search 3: 8-9',
    'number-trail 1: 5-6',
    'number-trail 2: 5-7',
    'number-trail 3: 5-8',
    'number-trail 4: 6-9',
    'matching-pairs 1: 5-9',
    'matching-pairs 2: 5-9',
    'matching-pairs 3: 5-9',
    'pokemon-names 1: 5-7',
    'pokemon-names 2: 5-8',
    'words 1: 5-9',
    'words 2: 5-9',
    'words 3: 8-9',
  ]);
});

// SCRUM-395: English 4 (5-7) adds one game at ages 5, 6, 7; English 5 (5-8) one at 5, 6, 7, 8:
// 14+2, 16+2, 17+2, 17+1, 14+0. SCRUM-413: Number trail 1 (5-6), 2 (5-7), 3 (5-8), 4 (6-9) add
// 3, 4, 3, 2, 1.
test('games per age: 5 -> 19, 6 -> 22, 7 -> 22, 8 -> 20, 9 -> 15 (SCRUM-324: +3 Pexeso each; SCRUM-395: + English 4-5; SCRUM-413: + Number trail)', () => {
  const perAge = Object.fromEntries(
    [5, 6, 7, 8, 9].map((age) => [
      age,
      LEVEL_AGES.filter((r) => r.from <= age && age <= r.to).length,
    ]),
  );
  expect(perAge).toEqual({ 5: 19, 6: 22, 7: 22, 8: 20, 9: 15 });
});

test('ageRange looks a game up by topic and level as shown', () => {
  expect(ageRange('add-subtract', 4)).toEqual({ from: 7, to: 9 });
  expect(ageRange('small-maths', 1)).toEqual({ from: 5, to: 6 });
  expect(ageRange('words', 3)).toEqual({ from: 8, to: 9 });
  expect(ageRange('pokemon-names', 1)).toEqual({ from: 5, to: 7 });
  expect(ageRange('pokemon-names', 2)).toEqual({ from: 5, to: 8 });
  expect(ageRange('pokemon-names', 3)).toBeUndefined();
  expect(ageRange('words', 4)).toBeUndefined();
  expect(ageRange('add-subtract', 6)).toBeUndefined();
  expect(ageRange('honey-hunt', 0)).toBeUndefined();
  expect(ageRange('matching-pairs', 3)).toEqual({ from: 5, to: 9 });
  expect(ageRange('matching-pairs', 4)).toBeUndefined();
  expect(ageRange('number-trail', 4)).toEqual({ from: 6, to: 9 });
  expect(ageRange('number-trail', 5)).toBeUndefined();
});

// SCRUM-403: the tree table's "Ages" column = from-to of the topic's levels.
test('topic ages: the youngest to the oldest age of the topic', () => {
  expect(Object.fromEntries(TOPICS.map((topic) => [topic, topicAges(topic)]))).toEqual({
    'small-maths': { from: 5, to: 7 },
    'add-subtract': { from: 6, to: 9 },
    'multiply-divide': { from: 8, to: 9 },
    'honey-hunt': { from: 5, to: 9 },
    'what-comes-next': { from: 5, to: 8 },
    'word-search': { from: 5, to: 9 },
    'number-trail': { from: 5, to: 9 },
    'matching-pairs': { from: 5, to: 9 },
    'pokemon-names': { from: 5, to: 8 },
    words: { from: 5, to: 9 },
  });
  expect(topicAges('words', [])).toBeUndefined();
});
