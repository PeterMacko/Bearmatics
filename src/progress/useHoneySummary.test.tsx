import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Streak } from './api';
import type { LessonSave } from './SummaryPoints';
import { honeyMoment, useHoneySummary } from './useHoneySummary';

// SCRUM-466/467/468: the summary's honey order with fake timers (fails on 6cf36e5: no such
// order, the summary only switched its number after 1 s).

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const saved = (streakBefore: number, extra: Partial<LessonSave> = {}): LessonSave => ({
  state: 'saved',
  added: 5,
  before: 100,
  after: 105,
  firstTry: 5,
  multiplier: 1,
  streakBefore,
  ...extra,
});
const streak = (days: number): Streak => ({ streak: days, frozen: false, today: true });

function setup(save: LessonSave | null, now: Streak) {
  return renderHook(
    (p: { shown: boolean; fillDone: boolean; save: LessonSave | null }) =>
      useHoneySummary({
        lessonSave: p.save,
        streak: now,
        shown: p.shown,
        fillDone: p.fillDone,
        noFill: false,
      }),
    { initialProps: { shown: true, fillDone: false, save } },
  );
}
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

test('a new ordinary day: old number while the points fill, then drops at once and the new number', () => {
  const save = saved(21);
  const hook = setup(save, streak(22));
  expect(hook.result.current.moment).toEqual({ kind: 'drops', from: 21, to: 22, cost: 0 });
  expect(hook.result.current.phase).toBe('wait');
  expect(hook.result.current.shownDays).toBe(21);
  advance(5000);
  expect(hook.result.current.phase).toBe('wait');
  hook.rerender({ shown: true, fillDone: true, save });
  advance(0);
  expect(hook.result.current.phase).toBe('drops');
  expect(hook.result.current.shownDays).toBe(22);
  expect(hook.result.current.fullOpen).toBe(false);
  act(() => hook.result.current.onDropsDone());
  expect(hook.result.current.phase).toBe('done');
  expect(hook.result.current.shownDays).toBe(22);
});

test('a second lesson the same day: no drops, no full screen', () => {
  const save = saved(22);
  const hook = setup(save, streak(22));
  hook.rerender({ shown: true, fillDone: true, save });
  advance(10000);
  expect(hook.result.current.moment).toBeNull();
  expect(hook.result.current.phase).toBeNull();
  expect(hook.result.current.shownDays).toBe(22);
});

test.each([6, 14, 30, 40, 60, 80, 120])(
  'milestone %i: no drops; the full screen opens 900 ms after the fill',
  (day) => {
    const save = saved(day - 1);
    const hook = setup(save, streak(day));
    expect(hook.result.current.moment?.kind).toBe('pour');
    hook.rerender({ shown: true, fillDone: true, save });
    advance(899);
    expect(hook.result.current.phase).toBe('wait');
    expect(hook.result.current.shownDays).toBe(day - 1);
    advance(1);
    expect(hook.result.current.phase).toBe('full');
    expect(hook.result.current.fullOpen).toBe(true);
    expect(hook.result.current.shownDays).toBe(day);
    act(() => hook.result.current.onFullDone());
    expect(hook.result.current.phase).toBe('done');
  },
);

test('no streak before: the new number at once (QA131-07), drops after the fill', () => {
  const save = saved(0);
  const hook = setup(save, streak(1));
  expect(hook.result.current.shownDays).toBe(1);
  hook.rerender({ shown: true, fillDone: true, save });
  advance(0);
  expect(hook.result.current.phase).toBe('drops');
});

test('warm-up: no drops, no milestone; frozen picture until the full screen closed, then the bar shrinks', () => {
  const save = saved(29, { warmUp: { cost: 3, missed: 1 } });
  // The warm-up keeps the number (29 stays 29, even next to a milestone).
  const hook = setup(save, streak(29));
  expect(hook.result.current.moment).toEqual({ kind: 'warm', from: 29, to: 29, cost: 3 });
  expect(hook.result.current.stillFrozen).toBe(true);
  hook.rerender({ shown: true, fillDone: true, save });
  advance(900);
  expect(hook.result.current.phase).toBe('full');
  expect(hook.result.current.stillFrozen).toBe(true);
  act(() => hook.result.current.onFullDone());
  expect(hook.result.current.phase).toBe('shrink');
  expect(hook.result.current.stillFrozen).toBe(false);
  advance(200);
  expect(hook.result.current.shrunk).toBe(1);
  advance(400);
  expect(hook.result.current.shrunk).toBe(3);
  expect(hook.result.current.phase).toBe('done');
});

test('leaving the summary before the full screen opens cancels it', () => {
  const save = saved(29);
  const hook = setup(save, streak(30));
  hook.rerender({ shown: true, fillDone: true, save });
  advance(500);
  expect(hook.result.current.phase).toBe('wait');
  hook.rerender({ shown: false, fillDone: false, save: null });
  advance(5000);
  expect(hook.result.current.phase).toBeNull();
  expect(hook.result.current.fullOpen).toBe(false);
});

test('honeyMoment: nothing for guests, a save in progress or an old answer without streakBefore', () => {
  expect(honeyMoment(null, streak(3))).toBeNull();
  expect(honeyMoment({ state: 'saving' }, streak(3))).toBeNull();
  expect(honeyMoment(saved(2), null)).toBeNull();
  const { streakBefore: _, ...old } = saved(2) as Extract<LessonSave, { state: 'saved' }>;
  expect(honeyMoment(old, streak(3))).toBeNull();
  // A retry after a lost answer: no warm-up reported (H2 deviation 5), the same streak.
  expect(honeyMoment(saved(12, { warmUp: undefined }), streak(12))).toBeNull();
});
