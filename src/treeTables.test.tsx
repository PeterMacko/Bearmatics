import { describe, expect, test } from 'vitest';
import type { Course } from './courses';
import { ageRange, LEVEL_AGES } from './levelAges';
import { ALL_GAMES, topicGame, TOPICS, type Topic } from './menuTree';
import { MULTIPLIER_ROWS, multiplierFor, type Multiplier } from './progress/multipliers';

// SCRUM-403 table test: main's (d39dbc9) age table and multiplier table, copied literally and
// keyed by course + level as shown in that course's menu. Every old game must keep its age range
// and its multiplier for every play of the day under its new key (topic + shown level).
const OLD_AGES: readonly [Course, number, number, number][] = [
  ['small', 1, 5, 6],
  ['small', 2, 5, 7],
  ['small', 3, 5, 7],
  ['math', 1, 6, 7],
  ['math', 2, 6, 8],
  ['math', 3, 7, 8],
  ['math', 4, 7, 9],
  ['math', 5, 8, 9],
  ['math', 6, 8, 9],
  ['math', 7, 8, 9],
  ['logic', 1, 5, 7],
  ['logic', 2, 5, 9],
  ['logic', 3, 5, 6],
  ['logic', 4, 5, 7],
  ['logic', 5, 5, 8],
  ['logic', 6, 5, 9],
  ['logic', 7, 5, 9],
  ['logic', 8, 5, 9],
  ['english', 1, 5, 9],
  ['english', 2, 5, 9],
  ['english', 3, 8, 9],
  ['english', 4, 5, 7],
  ['english', 5, 5, 8],
  ['wordsearch', 1, 5, 9],
  ['wordsearch', 2, 7, 9],
  ['wordsearch', 3, 8, 9],
];

type OldRow = {
  course: Course;
  levels: [number, number];
  plays: [number, number | null];
  multiplier: Multiplier;
};
const repeated = (course: Course, from: number, to: number): OldRow[] => [
  { course, levels: [from, to], plays: [3, 4], multiplier: 0.5 },
  { course, levels: [from, to], plays: [5, null], multiplier: 0.25 },
];
const bonus = (course: Course, from: number, to: number): OldRow => ({
  course,
  levels: [from, to],
  plays: [1, 1],
  multiplier: 1.5,
});
const OLD_MULTIPLIERS: readonly OldRow[] = [
  ...repeated('small', 1, 2),
  ...repeated('math', 1, 3),
  ...repeated('english', 1, 2),
  ...repeated('english', 4, 4),
  ...repeated('logic', 6, 8),
  bonus('small', 3, 3),
  bonus('math', 4, 7),
  bonus('english', 3, 3),
  bonus('english', 5, 5),
];
const oldMultiplier = (course: Course, level: number, play: number): Multiplier =>
  OLD_MULTIPLIERS.find(
    (r) =>
      r.course === course &&
      level >= r.levels[0] &&
      level <= r.levels[1] &&
      play >= r.plays[0] &&
      (r.plays[1] === null || play <= r.plays[1]),
  )?.multiplier ?? 1;

// The approved mapping (Jira SCRUM-403 tree table), old course + level -> topic + shown level.
const OLD_TO_NEW: readonly [Course, number, Topic, number][] = [
  ['small', 1, 'small-maths', 1],
  ['small', 2, 'small-maths', 2],
  ['small', 3, 'small-maths', 3],
  ['math', 1, 'add-subtract', 1],
  ['math', 2, 'add-subtract', 2],
  ['math', 3, 'add-subtract', 3],
  ['math', 4, 'add-subtract', 4],
  ['math', 5, 'add-subtract', 5],
  ['math', 6, 'multiply-divide', 1],
  ['math', 7, 'multiply-divide', 2],
  ['logic', 1, 'honey-hunt', 1],
  ['logic', 2, 'honey-hunt', 2],
  ['logic', 3, 'what-comes-next', 1],
  ['logic', 4, 'what-comes-next', 2],
  ['logic', 5, 'what-comes-next', 3],
  ['logic', 6, 'matching-pairs', 1],
  ['logic', 7, 'matching-pairs', 2],
  ['logic', 8, 'matching-pairs', 3],
  ['english', 1, 'words', 1],
  ['english', 2, 'words', 2],
  ['english', 3, 'words', 3],
  ['english', 4, 'pokemon-names', 1],
  ['english', 5, 'pokemon-names', 2],
  ['wordsearch', 1, 'word-search', 1],
  ['wordsearch', 2, 'word-search', 2],
  ['wordsearch', 3, 'word-search', 3],
];

describe('SCRUM-403: all 26 games old -> new keep their ages and multipliers', () => {
  test('the tree maps all 26 old games as approved', () => {
    expect(OLD_TO_NEW).toHaveLength(26);
    expect(OLD_AGES).toHaveLength(26);
    for (const [course, level, topic, shown] of OLD_TO_NEW)
      expect(topicGame(course, level), `${course} ${level}`).toEqual({ topic, shown });
    expect(OLD_AGES.map(([c, l]) => `${c}:${l}`)).toEqual(OLD_TO_NEW.map(([c, l]) => `${c}:${l}`));
    // SCRUM-413: + the 4 new Number trail games (no old game).
    expect(ALL_GAMES).toHaveLength(30);
    expect(LEVEL_AGES).toHaveLength(30);
    expect(ALL_GAMES.filter((g) => g.topic === 'number-trail')).toHaveLength(4);
  });

  test.each(OLD_AGES)('%s %i: same age range %i-%i', (course, level, from, to) => {
    const game = topicGame(course, level)!;
    expect(ageRange(game.topic, game.shown)).toEqual({ from, to });
  });

  test.each(OLD_AGES.map(([course, level]) => [course, level] as const))(
    '%s %i: same multiplier for plays 1-6 (and play 20)',
    (course, level) => {
      const game = topicGame(course, level)!;
      const plays = [1, 2, 3, 4, 5, 6, 20];
      expect(plays.map((p) => multiplierFor(game.topic, game.shown, p))).toEqual(
        plays.map((p) => oldMultiplier(course, level, p)),
      );
    },
  );

  test('the multiplier signs per topic (scope A.2)', () => {
    const signs = (topic: Topic) =>
      [1, 2, 3, 4, 5]
        .filter((shown) => ageRange(topic, shown))
        .map((shown) => {
          const first = multiplierFor(topic, shown, 1);
          const fifth = multiplierFor(topic, shown, 5);
          return first === 1.5 ? '★' : fifth === 0.25 ? '½/¼' : '×1';
        })
        .join(' ');
    expect(Object.fromEntries(TOPICS.map((topic) => [topic, signs(topic)]))).toEqual({
      'small-maths': '½/¼ ½/¼ ★',
      'add-subtract': '½/¼ ½/¼ ½/¼ ★ ★',
      'multiply-divide': '★ ★',
      'honey-hunt': '×1 ×1',
      'what-comes-next': '×1 ×1 ×1',
      'word-search': '×1 ×1 ×1',
      'number-trail': '½/¼ ½/¼ ½/¼ ½/¼',
      'matching-pairs': '½/¼ ½/¼ ½/¼',
      'pokemon-names': '½/¼ ★',
      words: '½/¼ ½/¼ ★',
    });
    // No row points at a game the tree does not have.
    for (const row of MULTIPLIER_ROWS)
      for (let shown = row.levels[0]; shown <= row.levels[1]; shown++)
        expect(ageRange(row.topic, shown), `${row.topic} ${shown}`).toBeDefined();
  });
});
