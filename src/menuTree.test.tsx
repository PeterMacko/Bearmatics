import { describe, expect, test } from 'vitest';
import { copy } from './i18n';
import { ageRange } from './levelAges';
import {
  ALL_GAMES,
  courseGame,
  MENU_TREE,
  ONE_GAME_TOPICS,
  SUBJECTS,
  subjectOf,
  subjectTopics,
  topicGame,
  topicLevels,
  TOPICS,
  type GameData,
  type Topic,
} from './menuTree';

// SCRUM-403: the approved tree table, literally (subject, topic, today's course + menu levels).
const TABLE = [
  ['maths', 'small-maths', 'small', [1, 2, 3]],
  ['maths', 'add-subtract', 'math', [1, 2, 3, 4, 5]],
  ['maths', 'multiply-divide', 'math', [6, 7]],
  ['logic', 'honey-hunt', 'logic', [1, 2]],
  ['logic', 'what-comes-next', 'logic', [3, 4, 5]],
  ['logic', 'word-search', 'wordsearch', [1, 2, 3]],
  // SCRUM-413: Number trail, Logic engine levels 9-12.
  ['logic', 'number-trail', 'logic', [9, 10, 11, 12]],
  ['memory', 'matching-pairs', 'logic', [6, 7, 8]],
  ['memory', 'pokemon-names', 'english', [4, 5]],
  ['english', 'words', 'english', [1, 2, 3]],
] as const;

describe('the menu tree (SCRUM-403)', () => {
  test('4 subjects in Home order, 10 topics, 30 games, as the approved table (SCRUM-413: +Number trail)', () => {
    expect(SUBJECTS).toEqual(['maths', 'logic', 'memory', 'english']);
    expect(TOPICS).toEqual(TABLE.map(([, topic]) => topic));
    expect(ALL_GAMES).toHaveLength(30);
    expect(ALL_GAMES).toEqual(
      TABLE.flatMap(([subject, topic, course, levels]) =>
        levels.map((courseLevel, i) => ({ subject, topic, shown: i + 1, course, courseLevel })),
      ),
    );
    expect(MENU_TREE.map((s) => s.topics.length)).toEqual([3, 4, 2, 1]);
  });

  test('every course level of today is in the tree exactly once', () => {
    const today = {
      small: [1, 2, 3],
      math: [1, 2, 3, 4, 5, 6, 7],
      logic: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      english: [1, 2, 3, 4, 5],
      wordsearch: [1, 2, 3],
    } as const;
    const keys = ALL_GAMES.map((g) => `${g.course}:${g.courseLevel}`);
    expect(new Set(keys).size).toBe(30);
    expect(keys.sort()).toEqual(
      Object.entries(today)
        .flatMap(([course, levels]) => levels.map((l) => `${course}:${l}`))
        .sort(),
    );
    // No game twice by its new key either.
    expect(new Set(ALL_GAMES.map((g) => `${g.topic}:${g.shown}`)).size).toBe(30);
  });

  test('the mapping works both ways for all 30 games', () => {
    for (const g of ALL_GAMES) {
      expect(topicGame(g.course, g.courseLevel)).toEqual({ topic: g.topic, shown: g.shown });
      expect(courseGame(g.topic, g.shown)).toEqual({ course: g.course, shown: g.courseLevel });
    }
    expect(topicGame('logic', 6)).toEqual({ topic: 'matching-pairs', shown: 1 });
    expect(topicGame('english', 5)).toEqual({ topic: 'pokemon-names', shown: 2 });
    expect(topicGame('math', 6)).toEqual({ topic: 'multiply-divide', shown: 1 });
    expect(courseGame('what-comes-next', 1)).toEqual({ course: 'logic', shown: 3 });
    expect(topicGame('logic', 9)).toEqual({ topic: 'number-trail', shown: 1 });
    expect(courseGame('number-trail', 4)).toEqual({ course: 'logic', shown: 12 });
    expect(topicGame('logic', 13)).toBeUndefined();
    expect(topicGame('small', 0)).toBeUndefined();
    expect(courseGame('words', 4)).toBeUndefined();
    expect(courseGame('honey-hunt', 0)).toBeUndefined();
  });

  test('subjects, topics and levels', () => {
    expect(subjectOf('word-search')).toBe('logic');
    expect(subjectOf('pokemon-names')).toBe('memory');
    expect(subjectOf('matching-pairs')).toBe('memory');
    expect(subjectOf('words')).toBe('english');
    expect(subjectOf('multiply-divide')).toBe('maths');
    for (const [subject, topic, , levels] of TABLE) {
      expect(subjectOf(topic)).toBe(subject);
      expect(topicLevels(topic)).toEqual(levels.map((_, i) => i + 1));
    }
    expect(subjectOf('number-trail')).toBe('logic');
    expect(topicLevels('number-trail')).toEqual([1, 2, 3, 4]);
    expect(subjectTopics('logic')).toEqual([
      'honey-hunt',
      'what-comes-next',
      'word-search',
      'number-trail',
    ]);
    expect(subjectTopics('memory')).toEqual(['matching-pairs', 'pokemon-names']);
    expect(subjectTopics('english')).toEqual(['words']);
  });

  // SCRUM-424: moved from the SCRUM-423 pin; order is not observable (callers ask `includes`).
  test('one-game topics: Matching pairs and Number trail (SCRUM-413), as a set', () => {
    expect(new Set(ONE_GAME_TOPICS)).toEqual(new Set(['matching-pairs', 'number-trail']));
  });

  // SCRUM-423 AC5, kept by the compiler (tsc -p tsconfig.json checks this file): a level needs
  // both its ages and its points rule. Each line fails tsc as unused once the field is written.
  test('a level without ages or without points does not compile', () => {
    // @ts-expect-error a level without ages
    const noAges: GameData = { points: 'none' };
    // @ts-expect-error a level without a points rule
    const noPoints: GameData = { ages: [5, 9] };
    expect([noAges, noPoints]).toHaveLength(2);
  });

  test("topic ages = from-to of the topic's levels in the age table", () => {
    const expected: Record<Topic, [number, number]> = {
      'small-maths': [5, 7],
      'add-subtract': [6, 9],
      'multiply-divide': [8, 9],
      'honey-hunt': [5, 9],
      'what-comes-next': [5, 8],
      'word-search': [5, 9],
      'number-trail': [5, 9],
      'matching-pairs': [5, 9],
      'pokemon-names': [5, 8],
      words: [5, 9],
    };
    for (const topic of TOPICS) {
      const ranges = ALL_GAMES.filter((g) => g.topic === topic).map((g) =>
        ageRange(g.topic, g.shown),
      );
      expect(ranges.every(Boolean)).toBe(true);
      const from = Math.min(...ranges.map((r) => r!.from));
      const to = Math.max(...ranges.map((r) => r!.to));
      expect([from, to]).toEqual(expected[topic]);
    }
  });
});

describe('the menu tree copy (SCRUM-403, approved verbatim)', () => {
  test('English', () => {
    const t = copy.en.tree;
    expect(t.subjectChoose).toBe('What shall we try?');
    expect(t.subjects).toEqual({
      maths: { name: 'Maths', line: 'Count, add, subtract, multiply and divide' },
      logic: {
        name: 'Logic',
        line: 'Plan the way, find what comes next, find hidden words, draw a trail',
      },
      memory: { name: 'Memory', line: 'Find the pairs, remember the names' },
      english: { name: 'English', line: 'Listen to English words and learn them' },
    });
    expect(t.topics).toEqual({
      'small-maths': {
        name: 'Small maths',
        line: 'Count pictures: add up to 12, take away up to 6',
      },
      'add-subtract': { name: 'Add & subtract', line: 'Up to 10, 20 and 100' },
      'multiply-divide': { name: 'Multiply & divide', line: 'With numbers 1–10' },
      'honey-hunt': { name: 'Honey hunt', line: 'Guide the bear to the honey with arrows' },
      'what-comes-next': {
        name: 'What comes next?',
        line: 'Find the picture that comes next or is missing',
      },
      'word-search': { name: 'Word search', line: 'Find English words hidden among the letters' },
      'number-trail': { name: 'Number trail', line: 'Draw one line through the numbers' },
      'matching-pairs': { name: 'Matching pairs', line: 'Turn two cards and find the pairs' },
      'pokemon-names': { name: 'Pokémon names', line: 'Which Pokémon is it? Tap its name' },
      words: { name: 'Words', line: 'Listen, choose and write English words' },
    });
    expect(t.levels).toEqual({
      'what-comes-next': { 1: 'Taking turns' },
      'matching-pairs': { 1: '6 pictures', 2: '10 pictures', 3: '15 pictures' },
      'pokemon-names': { 1: '2 names', 2: '4 names' },
    });
    expect(t.details).toEqual({ 'matching-pairs': 'Turn two cards and find the pairs' });
  });

  test('Slovak', () => {
    const t = copy.sk.tree;
    expect(t.subjectChoose).toBe('Čo skúsime?');
    expect(t.subjects).toEqual({
      maths: { name: 'Matematika', line: 'Počítaj, sčítaj, odčítaj, násob a deľ' },
      logic: {
        name: 'Logika',
        line: 'Naplánuj cestu, nájdi, čo príde ďalej, hľadaj skryté slová, kresli cestičku',
      },
      memory: { name: 'Pamäť', line: 'Nájdi dvojice, zapamätaj si mená' },
      english: { name: 'Angličtina', line: 'Počúvaj anglické slová a nauč sa ich' },
    });
    expect(t.topics).toEqual({
      'small-maths': {
        name: 'Malá matematika',
        line: 'Počítaj obrázky: sčítaj do 12, odoberaj do 6',
      },
      'add-subtract': { name: 'Sčítanie a odčítanie', line: 'Do 10, 20 a 100' },
      'multiply-divide': { name: 'Násobenie a delenie', line: 'S číslami 1–10' },
      'honey-hunt': { name: 'Cesta k medu', line: 'Priveď medveďa k medu šípkami' },
      'what-comes-next': {
        name: 'Čo príde ďalej?',
        line: 'Nájdi obrázok, ktorý príde ďalej alebo chýba',
      },
      'word-search': { name: 'Osemsmerovka', line: 'Nájdi anglické slová skryté medzi písmenami' },
      'number-trail': { name: 'Číselná cestička', line: 'Nakresli jednu čiaru cez čísla' },
      'matching-pairs': { name: 'Pexeso', line: 'Otoč dve karty a nájdi dvojice' },
      'pokemon-names': { name: 'Mená Pokémonov', line: 'Ktorý Pokémon to je? Ťukni na jeho meno' },
      words: { name: 'Slovíčka', line: 'Počúvaj, vyber a napíš anglické slová' },
    });
    expect(t.levels).toEqual({
      'what-comes-next': { 1: 'Striedanie' },
      'matching-pairs': { 1: '6 obrázkov', 2: '10 obrázkov', 3: '15 obrázkov' },
      'pokemon-names': { 1: '2 mená', 2: '4 mená' },
    });
    expect(t.details).toEqual({ 'matching-pairs': 'Otoč dve karty a nájdi dvojice' });
  });

  test('both languages name every subject and topic of the tree', () => {
    for (const lang of ['en', 'sk'] as const) {
      expect(Object.keys(copy[lang].tree.subjects)).toEqual(SUBJECTS);
      expect(Object.keys(copy[lang].tree.topics)).toEqual(TOPICS);
    }
  });
});

describe('Number trail in the Logic menu (SCRUM-413 AC1)', () => {
  test('levels 1-4 named 4×4 / 4×4 with walls / 6×6 / 6×6 with walls, ages 5-6, 5-7, 5-8, 6-9', () => {
    const names = (lang: 'en' | 'sk') =>
      [9, 10, 11, 12].map((level) => copy[lang].logicLevels[level as 9]);
    expect(names('en')).toEqual(['4×4', '4×4 with walls', '6×6', '6×6 with walls']);
    expect(names('sk')).toEqual(['4×4', '4×4 so stenami', '6×6', '6×6 so stenami']);
    const details = (lang: 'en' | 'sk') =>
      [9, 10, 11, 12].map((level) => copy[lang].logicDetails[level as 9]);
    expect(details('en')).toEqual(['Small board', 'Small board', 'Big board', 'Big board']);
    expect(details('sk')).toEqual(['Malá tabuľa', 'Malá tabuľa', 'Veľká tabuľa', 'Veľká tabuľa']);
    expect([1, 2, 3, 4].map((shown) => ageRange('number-trail', shown))).toEqual([
      { from: 5, to: 6 },
      { from: 5, to: 7 },
      { from: 5, to: 8 },
      { from: 6, to: 9 },
    ]);
  });
});
