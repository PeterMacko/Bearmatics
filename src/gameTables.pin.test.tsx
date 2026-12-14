// SCRUM-423: pins of today's per-game tables, captured as literals from main 0b1249e. The game
// registry (SCRUM-423) must keep every value below; this file is never edited by that work.
import { expect, test } from 'vitest';
import { gamesForAge } from './bearPicks/picker';
import { LEVEL_AGES, topicAges } from './levelAges';
import { isOneGameLevel } from './logic/levels';
import { ALL_GAMES, ONE_GAME_TOPICS, TOPICS } from './menuTree';
import { multiplierFor } from './progress/multipliers';

/** subject topic shown course courseLevel, in tree order. */
const GAMES = [
  'maths small-maths 1 small 1',
  'maths small-maths 2 small 2',
  'maths small-maths 3 small 3',
  'maths add-subtract 1 math 1',
  'maths add-subtract 2 math 2',
  'maths add-subtract 3 math 3',
  'maths add-subtract 4 math 4',
  'maths add-subtract 5 math 5',
  'maths multiply-divide 1 math 6',
  'maths multiply-divide 2 math 7',
  'logic honey-hunt 1 logic 1',
  'logic honey-hunt 2 logic 2',
  'logic what-comes-next 1 logic 3',
  'logic what-comes-next 2 logic 4',
  'logic what-comes-next 3 logic 5',
  'logic word-search 1 wordsearch 1',
  'logic word-search 2 wordsearch 2',
  'logic word-search 3 wordsearch 3',
  'logic number-trail 1 logic 9',
  'logic number-trail 2 logic 10',
  'logic number-trail 3 logic 11',
  'logic number-trail 4 logic 12',
  'memory matching-pairs 1 logic 6',
  'memory matching-pairs 2 logic 7',
  'memory matching-pairs 3 logic 8',
  'memory pokemon-names 1 english 4',
  'memory pokemon-names 2 english 5',
  'english words 1 english 1',
  'english words 2 english 2',
  'english words 3 english 3',
];

/** topic shown from-to, in table order. */
const AGES = [
  'small-maths 1 5-6',
  'small-maths 2 5-7',
  'small-maths 3 5-7',
  'add-subtract 1 6-7',
  'add-subtract 2 6-8',
  'add-subtract 3 7-8',
  'add-subtract 4 7-9',
  'add-subtract 5 8-9',
  'multiply-divide 1 8-9',
  'multiply-divide 2 8-9',
  'honey-hunt 1 5-7',
  'honey-hunt 2 5-9',
  'what-comes-next 1 5-6',
  'what-comes-next 2 5-7',
  'what-comes-next 3 5-8',
  'word-search 1 5-9',
  'word-search 2 7-9',
  'word-search 3 8-9',
  'number-trail 1 5-6',
  'number-trail 2 5-7',
  'number-trail 3 5-8',
  'number-trail 4 6-9',
  'matching-pairs 1 5-9',
  'matching-pairs 2 5-9',
  'matching-pairs 3 5-9',
  'pokemon-names 1 5-7',
  'pokemon-names 2 5-8',
  'words 1 5-9',
  'words 2 5-9',
  'words 3 8-9',
];

/** topic shown: multiplier at plays 1, 2, 3, 4, 5, 6 and 20. */
const MULTIPLIERS = [
  'small-maths 1: 1 1 0.5 0.5 0.25 0.25 0.25',
  'small-maths 2: 1 1 0.5 0.5 0.25 0.25 0.25',
  'small-maths 3: 1.5 1 1 1 1 1 1',
  'add-subtract 1: 1 1 0.5 0.5 0.25 0.25 0.25',
  'add-subtract 2: 1 1 0.5 0.5 0.25 0.25 0.25',
  'add-subtract 3: 1 1 0.5 0.5 0.25 0.25 0.25',
  'add-subtract 4: 1.5 1 1 1 1 1 1',
  'add-subtract 5: 1.5 1 1 1 1 1 1',
  'multiply-divide 1: 1.5 1 1 1 1 1 1',
  'multiply-divide 2: 1.5 1 1 1 1 1 1',
  'honey-hunt 1: 1 1 1 1 1 1 1',
  'honey-hunt 2: 1 1 1 1 1 1 1',
  'what-comes-next 1: 1 1 1 1 1 1 1',
  'what-comes-next 2: 1 1 1 1 1 1 1',
  'what-comes-next 3: 1 1 1 1 1 1 1',
  'word-search 1: 1 1 1 1 1 1 1',
  'word-search 2: 1 1 1 1 1 1 1',
  'word-search 3: 1 1 1 1 1 1 1',
  'number-trail 1: 1 1 0.5 0.5 0.25 0.25 0.25',
  'number-trail 2: 1 1 0.5 0.5 0.25 0.25 0.25',
  'number-trail 3: 1 1 0.5 0.5 0.25 0.25 0.25',
  'number-trail 4: 1 1 0.5 0.5 0.25 0.25 0.25',
  'matching-pairs 1: 1 1 0.5 0.5 0.25 0.25 0.25',
  'matching-pairs 2: 1 1 0.5 0.5 0.25 0.25 0.25',
  'matching-pairs 3: 1 1 0.5 0.5 0.25 0.25 0.25',
  'pokemon-names 1: 1 1 0.5 0.5 0.25 0.25 0.25',
  'pokemon-names 2: 1.5 1 1 1 1 1 1',
  'words 1: 1 1 0.5 0.5 0.25 0.25 0.25',
  'words 2: 1 1 0.5 0.5 0.25 0.25 0.25',
  'words 3: 1.5 1 1 1 1 1 1',
];

/** topic from-to (youngest to oldest age of its levels). */
const TOPIC_AGES = [
  'small-maths 5-7',
  'add-subtract 6-9',
  'multiply-divide 8-9',
  'honey-hunt 5-9',
  'what-comes-next 5-8',
  'word-search 5-9',
  'number-trail 5-9',
  'matching-pairs 5-9',
  'pokemon-names 5-8',
  'words 5-9',
];

/** Bear picks: the games of each age, in table order (seeded picks depend on it). */
const GAMES_FOR_AGE: Record<number, string[]> = {
  5: [
    'small-maths:1',
    'small-maths:2',
    'small-maths:3',
    'honey-hunt:1',
    'honey-hunt:2',
    'what-comes-next:1',
    'what-comes-next:2',
    'what-comes-next:3',
    'word-search:1',
    'number-trail:1',
    'number-trail:2',
    'number-trail:3',
    'matching-pairs:1',
    'matching-pairs:2',
    'matching-pairs:3',
    'pokemon-names:1',
    'pokemon-names:2',
    'words:1',
    'words:2',
  ],
  6: [
    'small-maths:1',
    'small-maths:2',
    'small-maths:3',
    'add-subtract:1',
    'add-subtract:2',
    'honey-hunt:1',
    'honey-hunt:2',
    'what-comes-next:1',
    'what-comes-next:2',
    'what-comes-next:3',
    'word-search:1',
    'number-trail:1',
    'number-trail:2',
    'number-trail:3',
    'number-trail:4',
    'matching-pairs:1',
    'matching-pairs:2',
    'matching-pairs:3',
    'pokemon-names:1',
    'pokemon-names:2',
    'words:1',
    'words:2',
  ],
  7: [
    'small-maths:2',
    'small-maths:3',
    'add-subtract:1',
    'add-subtract:2',
    'add-subtract:3',
    'add-subtract:4',
    'honey-hunt:1',
    'honey-hunt:2',
    'what-comes-next:2',
    'what-comes-next:3',
    'word-search:1',
    'word-search:2',
    'number-trail:2',
    'number-trail:3',
    'number-trail:4',
    'matching-pairs:1',
    'matching-pairs:2',
    'matching-pairs:3',
    'pokemon-names:1',
    'pokemon-names:2',
    'words:1',
    'words:2',
  ],
  8: [
    'add-subtract:2',
    'add-subtract:3',
    'add-subtract:4',
    'add-subtract:5',
    'multiply-divide:1',
    'multiply-divide:2',
    'honey-hunt:2',
    'what-comes-next:3',
    'word-search:1',
    'word-search:2',
    'word-search:3',
    'number-trail:3',
    'number-trail:4',
    'matching-pairs:1',
    'matching-pairs:2',
    'matching-pairs:3',
    'pokemon-names:2',
    'words:1',
    'words:2',
    'words:3',
  ],
  9: [
    'add-subtract:4',
    'add-subtract:5',
    'multiply-divide:1',
    'multiply-divide:2',
    'honey-hunt:2',
    'word-search:1',
    'word-search:2',
    'word-search:3',
    'number-trail:4',
    'matching-pairs:1',
    'matching-pairs:2',
    'matching-pairs:3',
    'words:1',
    'words:2',
    'words:3',
  ],
};

const PLAYS = [1, 2, 3, 4, 5, 6, 20];

test('ALL_GAMES: every game of the tree in tree order', () => {
  expect(
    ALL_GAMES.map((g) => `${g.subject} ${g.topic} ${g.shown} ${g.course} ${g.courseLevel}`),
  ).toEqual(GAMES);
});

test('LEVEL_AGES as text, in table order', () => {
  expect(LEVEL_AGES.map((r) => `${r.topic} ${r.shown} ${r.from}-${r.to}`)).toEqual(AGES);
});

test('multiplierFor: all 30 games at plays 1-6 and 20', () => {
  expect(
    ALL_GAMES.map(
      (g) =>
        `${g.topic} ${g.shown}: ${PLAYS.map((p) => multiplierFor(g.topic, g.shown, p)).join(' ')}`,
    ),
  ).toEqual(MULTIPLIERS);
});

test('ONE_GAME_TOPICS and isOneGameLevel for Logic levels 1-12', () => {
  expect(new Set(ONE_GAME_TOPICS)).toEqual(new Set(['matching-pairs', 'number-trail']));
  const levels = Array.from({ length: 12 }, (_, i) => i + 1);
  expect(levels.filter((level) => isOneGameLevel(level))).toEqual([6, 7, 8, 9, 10, 11, 12]);
});

test('topicAges per topic', () => {
  expect(
    TOPICS.map((t) => {
      const a = topicAges(t);
      return `${t} ${a?.from}-${a?.to}`;
    }),
  ).toEqual(TOPIC_AGES);
});

test('gamesForAge 5..9 in order', () => {
  for (const age of [5, 6, 7, 8, 9]) {
    expect(gamesForAge(age).map((g) => `${g.topic}:${g.shown}`)).toEqual(GAMES_FOR_AGE[age]);
  }
});
