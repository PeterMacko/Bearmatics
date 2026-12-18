// SCRUM-118 rules 1-3 with fixed dates (AC 1); SCRUM-467 automatic warm-up (AC5).
import { describe, expect, it } from 'vitest';
import { daysBetween, slovakDay } from '../shared/slovakDay';
import { finishDay, streakView, unlockCost, type StreakState } from './streak';

const s = (streak: number, lastDay: string | null): StreakState => ({ streak, lastDay });

describe('Slovak calendar day', () => {
  it('midnight in Slovakia, not UTC (winter, UTC+1)', () => {
    expect(slovakDay(Date.UTC(2026, 0, 14, 22, 59))).toBe('2026-01-14');
    expect(slovakDay(Date.UTC(2026, 0, 14, 23, 0))).toBe('2026-01-15');
  });
  it('midnight in summer (UTC+2)', () => {
    expect(slovakDay(Date.UTC(2026, 6, 14, 21, 59))).toBe('2026-07-14');
    expect(slovakDay(Date.UTC(2026, 6, 14, 22, 0))).toBe('2026-07-15');
  });
  it('summer/winter time changes do not skip or repeat a day', () => {
    // 2026-03-29 (23 h) and 2026-10-25 (25 h).
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
    expect(slovakDay(Date.UTC(2026, 2, 28, 23, 30))).toBe('2026-03-29');
    expect(slovakDay(Date.UTC(2026, 2, 29, 21, 59))).toBe('2026-03-29');
    expect(slovakDay(Date.UTC(2026, 2, 29, 22, 0))).toBe('2026-03-30');
    expect(slovakDay(Date.UTC(2026, 9, 25, 22, 59))).toBe('2026-10-25');
    expect(slovakDay(Date.UTC(2026, 9, 25, 23, 0))).toBe('2026-10-26');
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
  });
});

describe('cost (rule 3)', () => {
  it('10 per missed day, at most 10% rounded down, at least 1', () => {
    expect(unlockCost(2, 140)).toBe(14);
    expect(unlockCost(1, 140)).toBe(10);
    expect(unlockCost(1, 9)).toBe(1);
    expect(unlockCost(7, 5)).toBe(1);
    expect(unlockCost(3, 1000)).toBe(30);
    expect(unlockCost(7, 1000)).toBe(70);
  });
});

describe('finished lesson (rule 2)', () => {
  const today = '2026-11-16';
  it('first lesson ever -> 1', () => {
    expect(finishDay(s(0, null), today, 5)).toEqual({
      state: s(1, today),
      points: 5,
      warmUp: null,
    });
  });
  it('same day -> no change', () => {
    expect(finishDay(s(4, today), today, 50)).toEqual({
      state: s(4, today),
      points: 50,
      warmUp: null,
    });
  });
  it('next day -> +1', () => {
    expect(finishDay(s(4, '2026-11-15'), today, 50)).toEqual({
      state: s(5, today),
      points: 50,
      warmUp: null,
    });
  });
});

// SCRUM-467 AC5: a frozen streak with points warms up by itself: pays, keeps its number, today
// becomes its last day (no +1). Fails on main (e316132): finishDay returned an offer there.
describe('automatic warm-up (SCRUM-467)', () => {
  const today = '2026-11-16';
  it('1 missed day -> pays, same number, last day today', () => {
    expect(finishDay(s(4, '2026-11-14'), today, 50)).toEqual({
      state: s(4, today),
      points: 45,
      warmUp: { cost: 5, missed: 1 },
    });
  });
  it('7 missed days -> warm-up; 8 missed -> restart at 1 without warm-up', () => {
    expect(finishDay(s(9, '2026-11-08'), today, 500)).toEqual({
      state: s(9, today),
      points: 450,
      warmUp: { cost: 50, missed: 7 },
    });
    expect(finishDay(s(9, '2026-11-07'), today, 500)).toEqual({
      state: s(1, today),
      points: 500,
      warmUp: null,
    });
  });
  it('0 points -> restart at 1, nothing paid', () => {
    expect(finishDay(s(9, '2026-11-14'), today, 0)).toEqual({
      state: s(1, today),
      points: 0,
      warmUp: null,
    });
  });
  it('the example: 12-day streak, 2 missed, 140 points -> pays 14, 126 points, still 12', () => {
    expect(finishDay(s(12, '2026-11-13'), today, 140)).toEqual({
      state: s(12, today),
      points: 126,
      warmUp: { cost: 14, missed: 2 },
    });
  });
  it('a second lesson the same day: no second payment, no +1', () => {
    const first = finishDay(s(12, '2026-11-13'), today, 140);
    expect(finishDay(first.state, today, first.points + 5)).toEqual({
      state: s(12, today),
      points: 131,
      warmUp: null,
    });
  });
  it('the day after a warm-up -> +1 as usual', () => {
    const first = finishDay(s(12, '2026-11-13'), today, 140);
    expect(finishDay(first.state, '2026-11-17', first.points + 5)).toEqual({
      state: s(13, '2026-11-17'),
      points: 131,
      warmUp: null,
    });
  });
  it('the points never go below 0 (the cost is always payable)', () => {
    for (const points of [1, 2, 9, 10, 11, 19, 99, 100, 101, 1000])
      for (let missed = 1; missed <= 7; missed++) {
        const lastDay = new Date(Date.UTC(2026, 10, 15 - missed)).toISOString().slice(0, 10);
        const day = finishDay(s(3, lastDay), today, points);
        expect(day.warmUp?.missed).toBe(missed);
        expect(day.points).toBe(points - unlockCost(missed, points));
        expect(day.points).toBeGreaterThanOrEqual(0);
      }
    expect(finishDay(s(3, '2026-11-14'), today, 1)).toMatchObject({
      points: 0,
      state: s(3, today),
    });
  });
  it('across the summer-time change and the year end (day counted in Slovak time)', () => {
    // 2026-03-29 has 23 hours: last day 03-27, lesson on 03-30 -> 2 missed days.
    expect(finishDay(s(5, '2026-03-27'), '2026-03-30', 100).warmUp).toEqual({
      cost: 10,
      missed: 2,
    });
    // 2026-10-25 has 25 hours: last day 10-24, lesson on 10-26 -> 1 missed day.
    expect(finishDay(s(5, '2026-10-24'), '2026-10-26', 100).warmUp).toEqual({
      cost: 10,
      missed: 1,
    });
    expect(finishDay(s(5, '2026-12-30'), '2027-01-01', 100)).toMatchObject({
      state: s(5, '2027-01-01'),
      warmUp: { missed: 1 },
    });
    // Lesson at 23:30 UTC on 03-28 = 00:30 on 03-29 in Slovakia: yesterday was 03-28 -> +1.
    expect(finishDay(s(5, '2026-03-28'), slovakDay(Date.UTC(2026, 2, 28, 23, 30)), 100)).toEqual({
      state: s(6, '2026-03-29'),
      points: 100,
      warmUp: null,
    });
  });
});

describe('view', () => {
  const today = '2026-11-16';
  it('active, frozen, lost', () => {
    expect(streakView(s(0, null), today, 10)).toEqual({ streak: 0, frozen: false, today: false });
    expect(streakView(s(5, today), today, 10)).toEqual({ streak: 5, frozen: false, today: true });
    expect(streakView(s(5, '2026-11-15'), today, 10)).toEqual({
      streak: 5,
      frozen: false,
      today: false,
    });
    expect(streakView(s(5, '2026-11-14'), today, 10)).toEqual({
      streak: 5,
      frozen: true,
      today: false,
    });
    expect(streakView(s(5, '2026-11-08'), today, 10)).toEqual({
      streak: 5,
      frozen: true,
      today: false,
    });
    expect(streakView(s(5, '2026-11-07'), today, 10)).toEqual({
      streak: 0,
      frozen: false,
      today: false,
    });
    expect(streakView(s(5, '2026-11-14'), today, 0)).toEqual({
      streak: 0,
      frozen: false,
      today: false,
    });
    // After a warm-up today: the same number, lit for today.
    expect(streakView(finishDay(s(5, '2026-11-14'), today, 10).state, today, 9)).toEqual({
      streak: 5,
      frozen: false,
      today: true,
    });
  });
});
