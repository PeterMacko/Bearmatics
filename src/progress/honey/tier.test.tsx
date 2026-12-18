import { describe, expect, test } from 'vitest';
import { honeyTier, isMilestone, nextTierDay } from './tier';

// AC1: the tier table of SCRUM-461 (scope), written out by hand from the table, not from the
// function: days -> [front, back left, back right] or 'hive'.
const TABLE: [number, readonly [string, string | null, string | null] | 'hive'][] = [
  [0, ['dotted', null, null]],
  [1, ['little', null, null]],
  [5, ['little', null, null]],
  [6, ['half', null, null]],
  [13, ['half', null, null]],
  [14, ['full', null, null]],
  [29, ['full', null, null]],
  [30, ['half', 'full', 'empty']],
  [39, ['half', 'full', 'empty']],
  [40, ['empty', 'full', 'full']],
  [59, ['empty', 'full', 'full']],
  [60, ['half', 'full', 'full']],
  [79, ['half', 'full', 'full']],
  [80, ['full', 'full', 'full']],
  [119, ['full', 'full', 'full']],
  [120, 'hive'],
  [121, 'hive'],
  [999, 'hive'],
];

describe('honeyTier at every limit day (AC1)', () => {
  test.each(TABLE)('%i days', (days, expected) => {
    const tier = honeyTier(days);
    if (expected === 'hive') expect(tier).toEqual({ kind: 'hive' });
    else
      expect(tier).toEqual({
        kind: 'jars',
        front: expected[0],
        backLeft: expected[1],
        backRight: expected[2],
      });
  });
});

describe('nextTierDay', () => {
  test.each([
    [0, 6],
    [1, 6],
    [5, 6],
    [6, 14],
    [13, 14],
    [14, 30],
    [29, 30],
    [30, 40],
    [39, 40],
    [40, 60],
    [59, 60],
    [60, 80],
    [79, 80],
    [80, 120],
    [119, 120],
  ])('%i days -> %i', (days, next) => {
    expect(nextTierDay(days)).toBe(next);
  });
  test.each([120, 121, 999])('%i days -> null (the hive is the last picture)', (days) => {
    expect(nextTierDay(days)).toBeNull();
  });
});

test('milestone days are exactly 6, 14, 30, 40, 60, 80, 120', () => {
  const days = Array.from({ length: 200 }, (_, i) => i).filter(isMilestone);
  expect(days).toEqual([6, 14, 30, 40, 60, 80, 120]);
});
