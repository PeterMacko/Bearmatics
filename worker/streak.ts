// SCRUM-118: daily streak rules (pure functions, tested with fixed dates).
// A day is the calendar date in Slovak time (Europe/Bratislava, summer time included), decided
// on the server so a changed device clock does not matter.
// SCRUM-467: a frozen streak warms up by itself on the next finished lesson (no question, no +1).
import type { Streak, WarmUp } from '../shared/api-types';
import { daysBetween } from '../shared/slovakDay';

export type StreakState = {
  /** Days in a row with a finished lesson (missed days are never added). */
  streak: number;
  /** Last day with a finished lesson that counted, 'YYYY-MM-DD' in Slovak time. */
  lastDay: string | null;
};

/** Longest break that can still be warmed up. */
const MAX_MISSED = 7;
const COST_PER_DAY = 10;

/** Days without a lesson between the last counted day and today (0 = played yesterday). */
function missedDays(lastDay: string, today: string): number {
  return daysBetween(lastDay, today) - 1;
}

/**
 * 10 points per missed day, at most 10% of the points (rounded down), at least 1. With at least
 * 1 point it is never more than the points, so the total never goes below 0.
 */
export function unlockCost(missed: number, points: number): number {
  return Math.min(COST_PER_DAY * missed, Math.max(1, Math.floor(points / 10)));
}

/**
 * A lesson was finished (and counted) today. `points` already includes this lesson.
 * Frozen (1-7 missed days) with points > 0: pays the warm-up cost, the streak keeps its number
 * and today becomes its last day (no +1; the next day adds one as usual). Later the same day
 * nothing changes. More than 7 missed days or 0 points: starts again at 1.
 * Returns the new state, the points after any payment and the warm-up (or null).
 */
export function finishDay(
  before: StreakState,
  today: string,
  points: number,
): { state: StreakState; points: number; warmUp: WarmUp | null } {
  if (!before.lastDay || before.streak < 1)
    return { state: { streak: 1, lastDay: today }, points, warmUp: null };
  if (before.lastDay === today) return { state: before, points, warmUp: null };
  const missed = missedDays(before.lastDay, today);
  if (missed <= 0)
    return { state: { streak: before.streak + 1, lastDay: today }, points, warmUp: null };
  if (missed <= MAX_MISSED && points > 0) {
    const cost = unlockCost(missed, points);
    return {
      state: { streak: before.streak, lastDay: today },
      points: points - cost,
      warmUp: { cost, missed },
    };
  }
  return { state: { streak: 1, lastDay: today }, points, warmUp: null };
}

/** What the app shows: the current streak (0 = none) and whether it is frozen. */
export function streakView(state: StreakState, today: string, points: number): Streak {
  // today: a lesson already counted for the streak today (Peter: lit flame only then).
  if (!state.lastDay || state.streak < 1) return { streak: 0, frozen: false, today: false };
  if (state.lastDay === today) return { streak: state.streak, frozen: false, today: true };
  const missed = missedDays(state.lastDay, today);
  if (missed <= 0) return { streak: state.streak, frozen: false, today: false };
  if (missed <= MAX_MISSED && points > 0)
    return { streak: state.streak, frozen: true, today: false };
  return { streak: 0, frozen: false, today: false };
}
