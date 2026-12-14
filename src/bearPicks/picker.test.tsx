import { describe, expect, it } from 'vitest';
import { ageRange, MAX_AGE, MIN_AGE } from '../levelAges';
import { subjectOf, SUBJECTS, TOPICS, type Subject, type Topic } from '../menuTree';
import { seeded } from '../testing/seeded';
import { gamesForAge, pickAnother, pickGame, sameGame, type Game } from './picker';

const AGES = [5, 6, 7, 8, 9] as const;
const key = (g: Game) => `${g.topic}:${g.shown}`;
const fitsAge = (g: Game, age: number) => {
  const range = ageRange(g.topic, g.shown);
  return !!range && age >= range.from && age <= range.to;
};

/**
 * SCRUM-403: the EXACT chance of every game, from the real pickGame. It uses 3 rng values
 * (subject, topic, level), each choosing one of n <= 5 items by floor(value * n). Splitting
 * [0, 1) at every k/n (n <= 5) gives 10 pieces whose lengths in 60ths are below; inside a piece
 * every choice is the same, so one value per piece (its middle), weighted by its length, counts
 * every 60^3 equally likely value triple exactly. Shares are counts out of 60^3 (integers).
 */
const CUTS = [0, 12, 15, 20, 24, 30, 36, 40, 45, 48, 60]; // 0, 1/5, 1/4, 1/3, 2/5, 1/2, ... in 60ths
const PIECES = CUTS.slice(1).map((end, i) => ({
  value: (CUTS[i] + end) / 2 / 60,
  weight: end - CUTS[i],
}));
const TOTAL = 60 ** 3;
function exactCounts(age: number, exclude: (Game | null)[] = []) {
  const counts = new Map<string, number>();
  for (const a of PIECES)
    for (const b of PIECES)
      for (const c of PIECES) {
        const values = [a.value, b.value, c.value];
        let i = 0;
        const g = pickGame(age, exclude, () => values[i++])!;
        if (i !== 3) throw new Error(`pickGame used ${i} rng values`);
        counts.set(key(g), (counts.get(key(g)) ?? 0) + a.weight * b.weight * c.weight);
      }
  expect([...counts.values()].reduce((x, y) => x + y, 0)).toBe(TOTAL);
  return counts;
}
/** Share of each topic (or subject) as a fraction string "n/d" in lowest terms, 0 as "0". */
const gcd = (x: number, y: number): number => (y ? gcd(y, x % y) : x);
const frac = (n: number) => (n === 0 ? '0' : `${n / gcd(n, TOTAL)}/${TOTAL / gcd(n, TOTAL)}`);
function topicShares(counts: Map<string, number>) {
  const out = Object.fromEntries(TOPICS.map((t) => [t, 0])) as Record<Topic, number>;
  for (const [k, n] of counts) out[k.split(':')[0] as Topic] += n;
  return Object.fromEntries(TOPICS.map((t) => [t, frac(out[t])]));
}
function subjectShares(counts: Map<string, number>) {
  const out = Object.fromEntries(SUBJECTS.map((s) => [s, 0])) as Record<Subject, number>;
  for (const [k, n] of counts) out[subjectOf(k.split(':')[0] as Topic)] += n;
  return Object.fromEntries(SUBJECTS.map((s) => [s, frac(out[s])]));
}

describe('games per age (SCRUM-308 table, SCRUM-403 tree)', () => {
  it('pins the pool sizes 19 / 22 / 22 / 20 / 15 (SCRUM-413: + Number trail); every subject has a game at every age', () => {
    expect(AGES.map((age) => gamesForAge(age).length)).toEqual([19, 22, 22, 20, 15]);
    expect([MIN_AGE, MAX_AGE]).toEqual([5, 9]);
    const per = (age: number) => {
      const out: Partial<Record<Subject, number>> = {};
      for (const g of gamesForAge(age)) {
        const s = subjectOf(g.topic);
        out[s] = (out[s] ?? 0) + 1;
      }
      return out;
    };
    expect(AGES.map(per)).toEqual([
      { maths: 3, logic: 9, memory: 5, english: 2 },
      { maths: 5, logic: 10, memory: 5, english: 2 },
      { maths: 6, logic: 9, memory: 5, english: 2 },
      { maths: 6, logic: 7, memory: 4, english: 3 },
      { maths: 4, logic: 5, memory: 3, english: 3 },
    ]);
    // SCRUM-413: Bear picks offers the Number trail levels only at their ages.
    const trail = (age: number) =>
      gamesForAge(age)
        .filter((g) => g.topic === 'number-trail')
        .map((g) => g.shown);
    expect(AGES.map(trail)).toEqual([[1, 2, 3], [1, 2, 3, 4], [2, 3, 4], [3, 4], [4]]);
    // SCRUM-395: Bear picks offers the Pokémon names levels only at their ages.
    const names = (age: number) =>
      gamesForAge(age)
        .filter((g) => g.topic === 'pokemon-names')
        .map((g) => g.shown);
    expect(AGES.map(names)).toEqual([[1, 2], [1, 2], [1, 2], [2], []]);
  });
});

// SCRUM-403 A.4: a subject, then a topic, then a level, each with equal chance. Exact shares by
// enumeration (fractions, not sampling).
describe('exact shares: subject, then topic, then level', () => {
  it('age 7 per topic: Words 1/4; Honey hunt, What comes next?, Word search, Number trail 1/16; Small maths, Add & subtract, Matching pairs, Pokémon names 1/8', () => {
    const counts = exactCounts(7);
    expect(topicShares(counts)).toEqual({
      'small-maths': '1/8',
      'add-subtract': '1/8',
      'multiply-divide': '0',
      'honey-hunt': '1/16',
      'what-comes-next': '1/16',
      'word-search': '1/16',
      'number-trail': '1/16',
      'matching-pairs': '1/8',
      'pokemon-names': '1/8',
      words: '1/4',
    });
    // Inside a topic every level the same: Add & subtract 1-4 at 7 = 1/8 / 4 = 1/32 each.
    for (const shown of [1, 2, 3, 4])
      expect(frac(counts.get(`add-subtract:${shown}`)!)).toBe('1/32');
    // Every game of the age comes up, nothing else.
    expect([...counts.keys()].sort()).toEqual(gamesForAge(7).map(key).sort());
  });

  it('every age 5-9: each subject 1/4; topic shares per age', () => {
    const expected: Record<number, Record<Topic, string>> = {
      5: {
        'small-maths': '1/4',
        'add-subtract': '0',
        'multiply-divide': '0',
        'honey-hunt': '1/16',
        'what-comes-next': '1/16',
        'word-search': '1/16',
        'number-trail': '1/16',
        'matching-pairs': '1/8',
        'pokemon-names': '1/8',
        words: '1/4',
      },
      6: {
        'small-maths': '1/8',
        'add-subtract': '1/8',
        'multiply-divide': '0',
        'honey-hunt': '1/16',
        'what-comes-next': '1/16',
        'word-search': '1/16',
        'number-trail': '1/16',
        'matching-pairs': '1/8',
        'pokemon-names': '1/8',
        words: '1/4',
      },
      8: {
        'small-maths': '0',
        'add-subtract': '1/8',
        'multiply-divide': '1/8',
        'honey-hunt': '1/16',
        'what-comes-next': '1/16',
        'word-search': '1/16',
        'number-trail': '1/16',
        'matching-pairs': '1/8',
        'pokemon-names': '1/8',
        words: '1/4',
      },
      9: {
        'small-maths': '0',
        'add-subtract': '1/8',
        'multiply-divide': '1/8',
        'honey-hunt': '1/12',
        'what-comes-next': '0',
        'word-search': '1/12',
        'number-trail': '1/12',
        'matching-pairs': '1/4',
        'pokemon-names': '0',
        words: '1/4',
      },
    };
    for (const age of [5, 6, 8, 9]) {
      const counts = exactCounts(age);
      expect(subjectShares(counts), `age ${age}`).toEqual({
        maths: '1/4',
        logic: '1/4',
        memory: '1/4',
        english: '1/4',
      });
      expect(topicShares(counts), `age ${age}`).toEqual(expected[age]);
    }
  });

  it('excluding the only game of a topic: that topic gets nothing, its subject keeps 1/4', () => {
    // Age 5: Word search has only level 1. Turned down -> Honey hunt, What comes next? and
    // Number trail 1/12 each.
    const five = topicShares(exactCounts(5, [{ topic: 'word-search', shown: 1 }]));
    expect(five).toMatchObject({
      'honey-hunt': '1/12',
      'what-comes-next': '1/12',
      'number-trail': '1/12',
      'word-search': '0',
      'small-maths': '1/4',
      'matching-pairs': '1/8',
      'pokemon-names': '1/8',
      words: '1/4',
    });
    // Age 9: Honey hunt has only level 2; Logic's other topics (Word search, Number trail) share
    // Logic's 1/4.
    const nine = exactCounts(9, [{ topic: 'honey-hunt', shown: 2 }]);
    expect(topicShares(nine)).toMatchObject({
      'honey-hunt': '0',
      'word-search': '1/8',
      'number-trail': '1/8',
    });
    expect(subjectShares(nine)).toEqual({
      maths: '1/4',
      logic: '1/4',
      memory: '1/4',
      english: '1/4',
    });
  });

  it('excluding the last games of a subject: the 3 subjects left get 1/3 each', () => {
    // Age 5: English has Words 1-2 only; the game on screen and the last game are both Words.
    const counts = exactCounts(5, [
      { topic: 'words', shown: 1 },
      { topic: 'words', shown: 2 },
    ]);
    expect(subjectShares(counts)).toEqual({
      maths: '1/3',
      logic: '1/3',
      memory: '1/3',
      english: '0',
    });
    expect(topicShares(counts)).toMatchObject({
      'small-maths': '1/3',
      'honey-hunt': '1/12',
      'what-comes-next': '1/12',
      'word-search': '1/12',
      'number-trail': '1/12',
      'matching-pairs': '1/6',
      'pokemon-names': '1/6',
    });
  });
});

// AC1 / AC5: with a fixed seed, 10,000 picks per age only return games of that age, never the
// previous game, never the game just turned down; subject shares within +-3 points of the
// exact chance after the exclusions.
describe('10,000 picks per age (fixed seed)', () => {
  for (const age of AGES)
    it(`age ${age}: right age, never the previous or the turned-down game, equal subject shares`, () => {
      const rng = seeded(309_000 + age);
      const choose = seeded(age); // when the child presses "Choose another"
      let previous: Game | null = null; // the last played game of this run
      const chosen: Partial<Record<Subject, number>> = {};
      const expected: Partial<Record<Subject, number>> = {};
      let picks = 0;
      const count = (pick: Game, exclude: (Game | null)[]) => {
        // The subjects the pick could choose from (after the exclusions): 1/k each.
        const subjects = new Set(
          gamesForAge(age)
            .filter((g) => !exclude.some((x) => sameGame(g, x)))
            .map((g) => subjectOf(g.topic)),
        );
        for (const s of subjects) expected[s] = (expected[s] ?? 0) + 1 / subjects.size;
        const s = subjectOf(pick.topic);
        chosen[s] = (chosen[s] ?? 0) + 1;
        picks++;
      };
      while (picks < 10_000) {
        let shown: Game = pickGame(age, [previous], rng)!;
        count(shown, [previous]);
        expect(fitsAge(shown, age)).toBe(true);
        expect(sameGame(shown, previous)).toBe(false);
        // Sometimes "Choose another" (up to 3 times in a row), then the shown game is played.
        while (choose() < 0.4 && picks < 10_000) {
          const another = pickAnother(age, shown, previous, rng)!;
          count(another, [shown, previous]);
          expect(fitsAge(another, age)).toBe(true);
          expect(sameGame(another, shown)).toBe(false);
          expect(sameGame(another, previous)).toBe(false);
          shown = another;
        }
        previous = shown;
      }
      const deviations = (Object.keys(expected) as Subject[]).map(
        (s) => Math.abs(((chosen[s] ?? 0) - expected[s]!) / picks) * 100,
      );
      expect(Math.max(...deviations)).toBeLessThanOrEqual(3);
    });

  for (const age of AGES)
    it(`age ${age}: a fresh mode start (nothing excluded) gives every subject the same share`, () => {
      const rng = seeded(4242 + age);
      const tally: Record<string, number> = {};
      const levels: Record<string, number> = {};
      for (let i = 0; i < 10_000; i++) {
        const g = pickGame(age, [], rng)!;
        const s = subjectOf(g.topic);
        tally[s] = (tally[s] ?? 0) + 1;
        levels[key(g)] = (levels[key(g)] ?? 0) + 1;
      }
      expect(Object.keys(tally).sort()).toEqual([...SUBJECTS].sort());
      for (const s of SUBJECTS)
        expect(Math.abs((tally[s] / 10_000) * 100 - 25)).toBeLessThanOrEqual(3);
      // Every game of the age comes up.
      expect(Object.keys(levels).sort()).toEqual(gamesForAge(age).map(key).sort());
    });
});

describe('excluded games are removed before anything is chosen', () => {
  it('Choose another always shows a different game, also pressed many times in a row', () => {
    for (const age of AGES) {
      const rng = seeded(age * 7);
      let shown = pickGame(age, [], rng)!;
      const last = pickGame(age, [shown], rng)!;
      expect(sameGame(last, shown)).toBe(false);
      for (let i = 0; i < 500; i++) {
        const another = pickAnother(age, shown, last, rng)!;
        expect(another).not.toBeNull();
        expect(sameGame(another, shown)).toBe(false);
        expect(sameGame(another, last)).toBe(false);
        shown = another;
      }
    }
  });
  it('never the same game twice in a row, at every age, over 2,000 games each', () => {
    for (const age of AGES) {
      const rng = seeded(403_000 + age);
      let last: Game | null = null;
      for (let i = 0; i < 2_000; i++) {
        const next: Game = pickGame(age, [last], rng)!;
        expect(sameGame(next, last)).toBe(false);
        last = next;
      }
    }
  });
  it('a pool of two: Choose another keeps the last game out until only it is left', () => {
    const rows = [
      { topic: 'add-subtract' as const, shown: 1, from: 5, to: 5 },
      { topic: 'add-subtract' as const, shown: 2, from: 5, to: 5 },
    ];
    const one: Game = { topic: 'add-subtract', shown: 1 };
    const two: Game = { topic: 'add-subtract', shown: 2 };
    expect(pickGame(5, [one, two], Math.random, rows)).toBeNull();
    // Everything else excluded: the last played game comes back rather than nothing.
    expect(pickAnother(5, two, one, Math.random, rows)).toEqual(one);
    expect(pickGame(5, [one], () => 0.99, rows)).toEqual(two);
    expect(pickGame(6, [], Math.random, rows)).toBeNull();
  });
  it('an rng that returns exactly 1 (or 0) stays in range', () => {
    for (const age of AGES) {
      expect(
        fitsAge(
          pickGame(age, [], () => 1)!,
          age,
        ),
      ).toBe(true);
      expect(
        fitsAge(
          pickGame(age, [], () => 0)!,
          age,
        ),
      ).toBe(true);
    }
    // rng 0: the first subject, topic and level in tree order; rng 1: the last ones.
    expect(pickGame(7, [], () => 0)).toEqual({ topic: 'small-maths', shown: 2 });
    expect(pickGame(7, [], () => 1)).toEqual({ topic: 'words', shown: 2 });
    expect(pickGame(9, [], () => 0)).toEqual({ topic: 'add-subtract', shown: 4 });
  });
});

// SCRUM-324 + SCRUM-403: Matching pairs (old Logic 6-8) is a Memory topic: its exact share is
// 1/4 x 1/2 = 1/8 at ages 5-8 (with Pokémon names) and 1/4 at 9 (Memory's only topic), and every
// level comes up at every age.
describe('Matching pairs inside the Memory share', () => {
  it('10,000 seeded picks per age: each level comes, the share within 1.5 points', () => {
    const expected = { 5: 12.5, 6: 12.5, 7: 12.5, 8: 12.5, 9: 25 } as const;
    for (const age of AGES) {
      const rng = seeded(324_000 + age);
      const seen = new Set<number>();
      let hits = 0;
      for (let i = 0; i < 10_000; i++) {
        const g = pickGame(age, [], rng)!;
        if (g.topic === 'matching-pairs') {
          hits++;
          seen.add(g.shown);
        }
      }
      expect([...seen].sort(), `age ${age}`).toEqual([1, 2, 3]);
      expect(Math.abs(hits / 100 - expected[age]), `age ${age}`).toBeLessThan(1.5);
    }
  });
});
