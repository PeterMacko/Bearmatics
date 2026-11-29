import { expect, test } from 'vitest';
import { copy } from '../i18n';
import type { Session } from '../session';
import { lessonStatus, nextLabel, positionText } from './lessonText';

// SCRUM-335 RF-09: the five values every lesson view shows, built in one place.

const session = (patch: Partial<Session<number>> = {}): Session<number> => ({
  exercises: [1, 2, 3],
  index: 0,
  firstTry: 0,
  attempts: 1,
  solved: false,
  done: false,
  feedback: 'ready',
  hintStage: 0,
  reviewing: false,
  reviewQueue: [],
  ...patch,
});

test.each([
  ['ready', session()],
  ['solved', session({ solved: true, feedback: 'correct', index: 2 })],
  ['wrong', session({ feedback: 'incorrect', attempts: 2 })],
  ['review', session({ reviewing: true, reviewQueue: [1], solved: true, feedback: 'correct' })],
])('lessonStatus %s = positionText, the session flags and nextLabel', (_, s) => {
  for (const english of [false, true]) {
    const unit = english ? copy.sk.englishWord : copy.sk.exercise;
    expect(lessonStatus(copy.sk, s, unit, english)).toEqual({
      position: positionText(copy.sk, s, unit),
      reviewing: s.reviewing,
      solved: s.solved,
      feedback: s.feedback,
      nextLabel: nextLabel(copy.sk, s, english),
    });
  }
});

test('English lessons say "Next word", the others "Next"', () => {
  const solved = session({ solved: true, feedback: 'correct' });
  expect(lessonStatus(copy.en, solved, copy.en.englishWord, true).nextLabel).toBe(
    copy.en.englishNext,
  );
  expect(lessonStatus(copy.en, solved, copy.en.exercise).nextLabel).toBe(copy.en.next);
  expect(lessonStatus(copy.en, solved, copy.en.exercise).position).toBe('Exercise 1 of 3');
});
