import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import * as demoSeen from '../demoSeen';
import * as lessonTime from '../lessonTime';
import { useLessonRun } from './useLessonRun';

// SCRUM-335 W3b (W3a follow-up 8): the start pieces every lesson run shares.

afterEach(() => vi.restoreAllMocks());

function setup() {
  const calls: string[] = [];
  const beginLesson = vi.fn((_size: number, _place: unknown) => calls.push('beginLesson'));
  vi.spyOn(lessonTime, 'startLessonClock').mockImplementation((n) => {
    calls.push(`clock ${n}`);
  });
  const hook = renderHook(() =>
    useLessonRun({
      resetForNewSession: () => calls.push('resetForNewSession'),
      activateSound: async () => calls.push('activateSound'),
      beginLesson,
    }),
  );
  return { calls, beginLesson, result: hook.result };
}

test('freshRun: a new presentation, fresh sounds, then the sound woken', () => {
  const { calls, result } = setup();
  expect(result.current.presentation).toBe(0);
  act(() => result.current.freshRun());
  expect(result.current.presentation).toBe(1);
  expect(calls).toEqual(['resetForNewSession', 'activateSound']);
});

test('beginRun: the clock first, then the points lesson; bearPicks only when true', () => {
  const { calls, beginLesson, result } = setup();
  const place = { course: 'math', level: 2 } as const;
  act(() => result.current.beginRun(5, place, false));
  expect(calls).toEqual(['clock 5', 'beginLesson']);
  // SCRUM-403: the points lesson's place is the game in the menu tree.
  expect(beginLesson).toHaveBeenLastCalledWith(5, { topic: 'add-subtract', shown: 2 });
  expect(Object.keys(beginLesson.mock.lastCall![1] as object)).toEqual(['topic', 'shown']);
  act(() => result.current.beginRun(10, place, true));
  expect(beginLesson).toHaveBeenLastCalledWith(10, {
    topic: 'add-subtract',
    shown: 2,
    bearPicks: true,
  });
  act(() => result.current.beginRun(5, { course: 'logic', level: 7 }, false));
  expect(beginLesson).toHaveBeenLastCalledWith(5, { topic: 'matching-pairs', shown: 2 });
  act(() => result.current.beginRun(5, { course: 'english', level: 4 }, true));
  expect(beginLesson).toHaveBeenLastCalledWith(5, {
    topic: 'pokemon-names',
    shown: 1,
    bearPicks: true,
  });
});

test('showNext wakes the sound and shows a new presentation; demo numbers count up, done marks seen', () => {
  const { calls, result } = setup();
  const mark = vi.spyOn(demoSeen, 'markDemoSeen').mockImplementation(() => {});
  act(() => result.current.showNext());
  expect(calls).toEqual(['activateSound']);
  expect(result.current.presentation).toBe(1);
  act(() => result.current.nextPresentation());
  expect(result.current.presentation).toBe(2);
  act(() => result.current.showDemo());
  expect(result.current.demoRun).toBe(1);
  act(() => result.current.hideDemo());
  expect(result.current.demoRun).toBe(0);
  act(() => result.current.showDemo());
  expect(result.current.demoRun).toBe(2);
  act(() => result.current.demoDone('patterns')());
  expect(mark).toHaveBeenCalledWith('patterns');
  expect(result.current.demoRun).toBe(0);
});
