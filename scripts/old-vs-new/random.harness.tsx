// Old-vs-new jsdom harness, part 3: every seeded generator of the base revision and of the
// working tree, 200 seeds each. Same output, same number of rng() calls and the same next value
// of the stream (a changed call count shifts every later lesson of a seeded run), and the same
// error for a size the generator rejects. Run: node scripts/old-vs-new/run.mjs.
import { describe, expect, test, vi } from 'vitest';
import * as nLook from '../../shared/bearLook';
import * as oLook from '../../.old-vs-new/base/shared/bearLook';
import * as nGrownUp from '../../src/account/grownUp';
import * as oGrownUp from '../../.old-vs-new/base/src/account/grownUp';
import * as nPicker from '../../src/bearPicks/picker';
import * as oPicker from '../../.old-vs-new/base/src/bearPicks/picker';
import * as nListen from '../../src/english/listen';
import * as oListen from '../../.old-vs-new/base/src/english/listen';
import * as nWrite from '../../src/english/write';
import * as oWrite from '../../.old-vs-new/base/src/english/write';
import * as nPath from '../../src/logic/bearPath';
import * as oPath from '../../.old-vs-new/base/src/logic/bearPath';
import * as nPatterns from '../../src/logic/patterns';
import * as oPatterns from '../../.old-vs-new/base/src/logic/patterns';
import * as nPexeso from '../../src/logic/pexeso';
import * as oPexeso from '../../.old-vs-new/base/src/logic/pexeso';
import * as nEngine from '../../src/math/engine';
import * as oEngine from '../../.old-vs-new/base/src/math/engine';
import { seeded } from '../../src/testing/seeded';
import * as nGrid from '../../src/wordsearch/grid';
import * as oGrid from '../../.old-vs-new/base/src/wordsearch/grid';
import * as oRandom from '../../.old-vs-new/base/shared/random';
import * as nLetters from '../../src/wordsearch/useLettersMode';
import { appendStats } from './kit';

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);
type Draw = (rng: () => number) => unknown;

/** Output (or the error) plus the number of rng() calls and the next value of the stream. */
function run(seed: number, fn: Draw) {
  const source = seeded(seed);
  let calls = 0;
  const rng = () => {
    calls++;
    return source();
  };
  let out: unknown;
  try {
    out = fn(rng);
  } catch (e) {
    out = `THROW ${(e as Error).name}: ${(e as Error).message}`;
  }
  return { out: JSON.stringify(out), calls, next: source() };
}

let compared = 0;
const same = (base: Draw, head: Draw) => {
  for (const seed of SEEDS) {
    expect(run(seed, head), `seed ${seed}`).toEqual(run(seed, base));
    compared++;
  }
};
const done = () => appendStats(`${compared} seeded draws compared`, [], []);

describe('random draws', () => {
  test('maths lessons', () => {
    compared = 0;
    for (const level of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const)
      for (const size of [5, 10, 20])
        same(
          (r) => oEngine.generateSession(level, size, r),
          (r) => nEngine.generateSession(level, size, r),
        );
    done();
  });
  test('English lessons', () => {
    compared = 0;
    for (const size of [5, 10, 20]) {
      for (const level of [1, 2] as const)
        same(
          (r) => oListen.generateWordSession(level, size, r),
          (r) => nListen.generateWordSession(level, size, r),
        );
      same(
        (r) => oWrite.generateWriteSession(size, r),
        (r) => nWrite.generateWriteSession(size, r),
      );
    }
    done();
  });
  test('Logic: bear path, stones, patterns, Pexeso', () => {
    compared = 0;
    for (const size of [5, 10, 20]) {
      same(
        (r) => oPath.generateBearSession(size, r),
        (r) => nPath.generateBearSession(size, r),
      );
      same(
        (r) => oPath.generateStoneSession(size, r),
        (r) => nPath.generateStoneSession(size, r),
      );
      for (const level of [3, 4, 5] as const)
        same(
          (r) => oPatterns.generatePatternSession(level, size, r),
          (r) => nPatterns.generatePatternSession(level, size, r),
        );
    }
    for (const pairs of [6, 10, 15] as const)
      same(
        (r) => oPexeso.newGame(pairs, r),
        (r) => nPexeso.newGame(pairs, r),
      );
    done();
  });
  test('word search lessons', () => {
    compared = 0;
    for (const level of [1, 2, 3] as const)
      for (const size of [5, 10])
        same(
          (r) => oGrid.generateSearchLesson(level, size, r),
          (r) => nGrid.generateSearchLesson(level, size, r),
        );
    done();
  });
  test('word search letters mode: letter choices (Math.random as in the app)', () => {
    compared = 0;
    // ffde8eb src/wordsearch/WordSearchView.tsx:34-43, module-private there: copied verbatim.
    const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    function baseLetterChoices(word: string): string[] {
      const letters = [...new Set(oGrid.gridLetters(word))];
      const others = [...ALPHABET].filter((letter) => !letters.includes(letter));
      for (let i = 0; i < 2; i++)
        letters.push(others.splice(Math.floor(Math.random() * others.length), 1)[0]);
      return oRandom.shuffled(letters, Math.random);
    }
    // The app calls it without an rng (Math.random): stub Math.random with the seeded stream.
    const viaMath = (fn: () => unknown) => (rng: () => number) => {
      const spy = vi.spyOn(Math, 'random').mockImplementation(rng);
      try {
        return fn();
      } finally {
        spy.mockRestore();
      }
    };
    for (const word of nGrid.SEARCH_WORDS.slice(0, 40)) {
      same(
        viaMath(() => baseLetterChoices(word)),
        viaMath(() => nLetters.letterChoices(word)),
      );
      same(
        viaMath(() => baseLetterChoices(word)),
        (r) => nLetters.letterChoices(word, r),
      );
    }
    done();
  });
  test('Bear picks, bear looks, grown-up question', () => {
    compared = 0;
    for (const age of [4, 5, 6, 7, 8, 9]) {
      same(
        (r) => oPicker.pickGame(age, [], r),
        (r) => nPicker.pickGame(age, [], r),
      );
      const shown = nPicker.pickGame(age, [], seeded(age));
      if (shown)
        same(
          (r) => oPicker.pickAnother(age, shown, null, r),
          (r) => nPicker.pickAnother(age, shown, null, r),
        );
    }
    same(
      (r) => oLook.randomLook(r),
      (r) => nLook.randomLook(r),
    );
    for (let count = 1; count <= 8; count++)
      same(
        (r) => oLook.randomLooks(count, r),
        (r) => nLook.randomLooks(count, r),
      );
    same(
      (r) => oGrownUp.grownUpQuestion(r),
      (r) => nGrownUp.grownUpQuestion(r),
    );
    done();
  });
});

test('sizes the generators reject: the same error', () => {
  compared = 0;
  for (const size of [0, 1, 6, 15, 21, -5, 5.5, NaN]) {
    same(
      (r) => oEngine.generateSession(3, size, r),
      (r) => nEngine.generateSession(3, size, r),
    );
    same(
      (r) => oGrid.generateSearchLesson(1, size, r),
      (r) => nGrid.generateSearchLesson(1, size, r),
    );
    same(
      (r) => oPath.generateBearSession(size, r),
      (r) => nPath.generateBearSession(size, r),
    );
    same(
      (r) => oPath.generateStoneSession(size, r),
      (r) => nPath.generateStoneSession(size, r),
    );
    same(
      (r) => oWrite.generateWriteSession(size, r),
      (r) => nWrite.generateWriteSession(size, r),
    );
    same(
      (r) => oListen.generateWordSession(1, size, r),
      (r) => nListen.generateWordSession(1, size, r),
    );
    same(
      (r) => oPatterns.generatePatternSession(3, size, r),
      (r) => nPatterns.generatePatternSession(3, size, r),
    );
  }
  done();
});
