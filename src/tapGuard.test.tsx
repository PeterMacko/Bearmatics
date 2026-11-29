import { afterEach, describe, expect, it, test, vi } from 'vitest';
import {
  ignoreRepeatClick,
  ignoreSettlingTap,
  SCREEN_SETTLE_MS,
  TAP_GAP_MS,
  tooSoonAfter,
} from './tapGuard';

// SCRUM-335 W2a (review RF-05): the shared tap guard, every keyboard rule as each screen has it.
// W2c: the guard tests of the old ignoreRepeatClick.test.tsx and useModalFocus.test.tsx live here
// too (same titles), and the settle table now runs the app's ignoreSettlingTap.

afterEach(() => vi.restoreAllMocks());
const at = (now: number) => vi.spyOn(performance, 'now').mockReturnValue(now);
const click = (detail: number) => ({ detail, preventDefault: vi.fn() });

test('the named times', () => {
  expect(SCREEN_SETTLE_MS).toBe(600);
  expect(TAP_GAP_MS).toEqual({ basket: 350, card: 300, letter: 500 });
});

test('tooSoonAfter: before and after the time, the caller clock and an unknown start', () => {
  at(1599);
  expect(tooSoonAfter(1000)).toBe(true);
  at(1600);
  expect(tooSoonAfter(1000)).toBe(false);
  expect(tooSoonAfter(1000, { ms: 601 })).toBe(true);
  expect(tooSoonAfter(1000, { now: 1100, ms: 300 })).toBe(true);
  expect(tooSoonAfter(1000, { now: 1300, ms: 300 })).toBe(false);
  expect(tooSoonAfter(null)).toBe(true);
  expect(tooSoonAfter(null, { unknown: false })).toBe(false);
});

test.each([
  // [keyboard rule, detail, ms since shown, ignored]
  ['pass', 0, 100, false],
  ['pass', 1, 100, true],
  ['pass', 2, 100, true],
  ['pass', 0, 700, false],
  ['pass', 1, 700, false],
  ['pass', 2, 700, true],
  ['wait', 0, 100, true],
  ['wait', 1, 100, true],
  ['wait', 2, 100, true],
  ['wait', 0, 700, false],
  ['wait', 1, 700, false],
  ['wait', 2, 700, true],
] as const)('keyboard %s, detail %s, %s ms after: ignored %s', (rule, detail, after, ignored) => {
  at(1000 + after);
  const event = click(detail);
  expect(ignoreSettlingTap(event, 1000, rule)).toBe(ignored);
  expect(event.preventDefault).toHaveBeenCalledTimes(ignored ? 1 : 0);
});

test('an unknown start counts as too soon for a pointer tap; keyboard passes or waits', () => {
  at(5000);
  expect(ignoreSettlingTap(click(1), null, 'pass')).toBe(true);
  expect(ignoreSettlingTap(click(0), null, 'pass')).toBe(false);
  expect(ignoreSettlingTap(click(0), null, 'wait')).toBe(true);
});

// SCRUM-335 Wave 0 (review RF-05, from ignoreRepeatClick.test.tsx): the settle guard as one table: click
// `detail` 0 (keyboard), 1 (a tap) and 2 (the repeat click of a double tap), before and after
// SCREEN_SETTLE_MS since the screen appeared, under both keyboard rules found in the app:
// 'pass' (keyboard activation is never too soon: Bear picks, course choice, Pexeso, hint) and
// 'guard' (the keyboard waits too: streak offer, profile grown-up window). A later shared
// tap-guard helper must keep every row.

type KeyboardRule = 'pass' | 'guard';

/** A screen's click `elapsed` ms after it appeared, through the app's guard ('guard' = 'wait'). */
function guardedClick(detail: number, elapsed: number, keyboard: KeyboardRule) {
  at(1000 + elapsed);
  const event = { detail, preventDefault: vi.fn() };
  const ignored = ignoreSettlingTap(event, 1000, keyboard === 'guard' ? 'wait' : 'pass');
  return { ignored, prevented: event.preventDefault.mock.calls };
}

// [detail, ms since the screen appeared, keyboard rule, ignored?]
const TABLE: [number, number, KeyboardRule, boolean][] = [
  [0, 0, 'pass', false],
  [0, 599, 'pass', false],
  [0, 600, 'pass', false],
  [0, 5000, 'pass', false],
  [1, 0, 'pass', true],
  [1, 599, 'pass', true],
  [1, 600, 'pass', false],
  [1, 5000, 'pass', false],
  [2, 0, 'pass', true],
  [2, 599, 'pass', true],
  [2, 600, 'pass', true],
  [2, 5000, 'pass', true],
  [0, 0, 'guard', true],
  [0, 599, 'guard', true],
  [0, 600, 'guard', false],
  [0, 5000, 'guard', false],
  [1, 0, 'guard', true],
  [1, 599, 'guard', true],
  [1, 600, 'guard', false],
  [1, 5000, 'guard', false],
  [2, 0, 'guard', true],
  [2, 599, 'guard', true],
  [2, 600, 'guard', true],
  [2, 5000, 'guard', true],
];

describe('ignoreRepeatClick with the screen settle time', () => {
  test('the settle time is 600 ms', () => {
    expect(SCREEN_SETTLE_MS).toBe(600);
  });

  test.each(TABLE)(
    'detail %i, %i ms after the screen appeared, keyboard %s: ignored %s',
    (detail, elapsed, keyboard, ignored) => {
      const result = guardedClick(detail, elapsed, keyboard);
      expect(result.ignored).toBe(ignored);
      // An ignored click is cancelled (no default action, e.g. no form submit); a passing one not.
      expect(result.prevented).toHaveLength(ignored ? 1 : 0);
    },
  );

  test('without a settle time only the repeat click of a double tap is ignored', () => {
    for (const [detail, ignored] of [
      [0, false],
      [1, false],
      [2, true],
      [3, true],
    ] as const) {
      const event = { detail, preventDefault: vi.fn() };
      expect(ignoreRepeatClick(event)).toBe(ignored);
      expect(event.preventDefault).toHaveBeenCalledTimes(ignored ? 1 : 0);
    }
  });
});

// From useModalFocus.test.tsx (SCRUM-281).
describe('ignoreRepeatClick', () => {
  const click = (detail: number) => ({ detail, preventDefault: vi.fn() });

  it('cancels the repeat click of a double tap', () => {
    const event = click(2);
    expect(ignoreRepeatClick(event)).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('lets single clicks and keyboard activation through', () => {
    for (const detail of [0, 1]) {
      const event = click(detail);
      expect(ignoreRepeatClick(event)).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
  });

  it('also cancels a single click while it comes too soon', () => {
    const event = click(1);
    expect(ignoreRepeatClick(event, true)).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(ignoreRepeatClick(click(0), true)).toBe(true);
  });
});
