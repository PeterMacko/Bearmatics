import { expect, test } from 'vitest';
import { copy } from '../i18n';
import { seeded } from '../testing/seeded';
import { generateSearchLesson } from './grid';
import { createSearchLesson, findWord, searchMessage, tapCell, wrongTry } from './lesson';
import { letterChoices } from './useLettersMode';

// SCRUM-335 W3c (review RF-12): the parts taken out of WordSearchView.
const t = copy.en;

test('letterChoices: the word letters once each plus two others; 2 + one rng() per place after the first', () => {
  for (const seed of [1, 2, 3]) {
    const source = seeded(seed);
    let calls = 0;
    const choices = letterChoices('apple', () => {
      calls++;
      return source();
    });
    expect(choices).toHaveLength(6);
    expect(new Set(choices).size).toBe(6);
    expect(choices).toEqual(expect.arrayContaining(['A', 'P', 'L', 'E']));
    expect(calls).toBe(2 + 5);
  }
  // rng 0: the two others are the first two free letters, then the shuffle from the end.
  expect(letterChoices('cab', () => 0)).toEqual(['A', 'B', 'D', 'E', 'C']);
});

// W3c follow-up 8: one seeded golden list, so a changed draw order fails in CI (the old-vs-new
// harness pinned it alone before).
test('letterChoices: seeded golden lists', () => {
  expect(
    (
      [
        ['apple', 1],
        ['apple', 2],
        ['bear', 3],
        ['honey', 4],
        ['cab', 5],
      ] as const
    ).map(([word, seed]) => letterChoices(word, seeded(seed)).join('')),
  ).toEqual(['HLPAKE', 'NHALEP', 'BIAERP', 'ORFNHYE', 'UCBIA']);
});

test('searchMessage: start, second letter, found, wrong pair, wrong letter, all found', () => {
  const lesson = createSearchLesson(1, generateSearchLesson(1, 5, seeded(7)));
  const puzzle = lesson.puzzles[0];
  expect(searchMessage(t, lesson)).toBe(t.searchReady);
  expect(searchMessage(t, tapCell(lesson, puzzle.words[0].cells[0]))).toBe(t.searchSecond);
  const one = findWord(lesson, 0);
  expect(searchMessage(t, one)).toBe(`Well done, you found ${puzzle.words[0].word.toUpperCase()}!`);
  expect(searchMessage(t, wrongTry(one, [puzzle.words[0].cells[0]]))).toBe(t.searchWrong);
  expect(searchMessage(t, wrongTry(one))).toBe(t.searchLetterWrong);
  const all = puzzle.words.reduce((l, _, i) => findWord(l, i), lesson);
  expect(searchMessage(t, all)).toBe(t.searchAllFound);
});
