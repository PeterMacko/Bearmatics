import { afterEach, expect, test } from 'vitest';
import { fixMultiplier, newLesson, savedView } from './lessonRecord';
import { lessonPoints } from './multipliers';
import { addPlay } from './playCounts';

// SCRUM-335 W3c (review RF-10): the lesson record's pure steps, taken out of useLessonPoints.
const DAY = '2026-11-29';
afterEach(() => localStorage.clear());

test('newLesson: nothing earned, no multiplier, ID null until asked', async () => {
  const lesson = newLesson(10, { topic: 'add-subtract', shown: 4 });
  expect(lesson).toMatchObject({
    size: 10,
    saved: false,
    signedOut: false,
    retried: false,
    earned: 0,
    place: { topic: 'add-subtract', shown: 4 },
    multiplier: null,
    day: null,
    firstTry: 0,
    counted: false,
  });
  expect(await lesson.id).toBeNull();
});

test('fixMultiplier: first try capped at the size, the plays before it decide the multiplier', () => {
  const first = newLesson(5, { topic: 'add-subtract', shown: 4 });
  fixMultiplier(first, 7, 'password:kid', DAY);
  expect(first).toMatchObject({ day: DAY, firstTry: 5, multiplier: 1.5 });
  expect(first.earned).toBe(lessonPoints(5, 1.5, false));
  addPlay('password:kid', DAY, 'add-subtract', 4);
  const second = newLesson(5, { topic: 'add-subtract', shown: 4 });
  fixMultiplier(second, 3, 'password:kid', DAY);
  expect(second).toMatchObject({ firstTry: 3, multiplier: 1, earned: lessonPoints(3, 1, false) });
  // Signed out or no place: x1; Bear picks adds its own bonus.
  const out = newLesson(5, { topic: 'add-subtract', shown: 4 });
  fixMultiplier(out, 4, null, DAY);
  expect(out.multiplier).toBe(1);
  const picks = newLesson(5, { topic: 'honey-hunt', shown: 2, bearPicks: true });
  fixMultiplier(picks, 4, 'password:kid', DAY);
  expect(picks).toMatchObject({ multiplier: 1, earned: lessonPoints(4, 1, true) });
});

test('savedView: the answer as the summary shows it; a retry that was already counted', () => {
  const lesson = newLesson(5, { topic: 'honey-hunt', shown: 2, bearPicks: true });
  fixMultiplier(lesson, 4, 'password:kid', DAY);
  const reply = {
    points: 50,
    streak: 1,
    frozen: false,
    today: true,
    added: 6,
    warmUp: null,
    streakBefore: 1,
  };
  expect(savedView(reply, lesson)).toEqual({
    state: 'saved',
    streakBefore: 1,
    added: 6,
    before: 44,
    after: 50,
    firstTry: 4,
    multiplier: 1,
    bearPicks: true,
  });
  lesson.retried = true;
  expect(savedView({ ...reply, added: 0 }, lesson)).toMatchObject({
    added: lesson.earned,
    before: 50 - lesson.earned,
  });
  const plain = newLesson(5, null);
  expect(savedView({ ...reply, added: 0 }, plain)).toEqual({
    state: 'saved',
    streakBefore: 1,
    added: 0,
    before: 50,
    after: 50,
    firstTry: 0,
    multiplier: 1,
  });
});

// SCRUM-467 (fails on e316132: the warm-up's cost was not added back, the fill started too low).
test('savedView: a warm-up lesson fills from the total before it; the reply carries cost and streakBefore', () => {
  const lesson = newLesson(5, null);
  fixMultiplier(lesson, 5, null, DAY);
  const reply = {
    points: 126,
    streak: 12,
    frozen: false,
    today: true,
    added: 5,
    warmUp: { cost: 14, missed: 2 },
    streakBefore: 12,
  };
  expect(savedView(reply, lesson)).toEqual({
    state: 'saved',
    added: 5,
    before: 135,
    after: 140,
    firstTry: 5,
    multiplier: 1,
    warmUp: { cost: 14, missed: 2 },
    streakBefore: 12,
  });
});
