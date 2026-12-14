import { afterEach, describe, expect, it } from 'vitest';
import { slovakDay } from '../../shared/slovakDay';
import {
  MULTIPLIER_ROWS,
  multipliedPoints,
  multiplierFor,
  type MultiplierRow,
} from './multipliers';
import { PLAYS_KEY, addPlay, dayShift, playDay, playsAccountKey, playsToday } from './playCounts';

// SCRUM-413 (AC6): Number trail, one puzzle per lesson saved as size 5 (levels 1-2) or 10
// (levels 3-4); 3 / 5 after Next step. Plays 1-5 of one level on one day: x1 x1 x1/2 x1/2 x1/4.
describe('Number trail points per play of the day (SCRUM-413)', () => {
  it.each([
    [1, 5, [5, 5, 3, 3, 2], [3, 3, 2, 2, 1]],
    [2, 5, [5, 5, 3, 3, 2], [3, 3, 2, 2, 1]],
    [3, 10, [10, 10, 5, 5, 3], [5, 5, 3, 3, 2]],
    [4, 10, [10, 10, 5, 5, 3], [5, 5, 3, 3, 2]],
  ] as const)('level %i (size %i)', (level, size, unhelped, helped) => {
    const plays = [1, 2, 3, 4, 5];
    expect(plays.map((play) => multiplierFor('number-trail', level, play))).toEqual([
      1, 1, 0.5, 0.5, 0.25,
    ]);
    const points = (firstTry: number) =>
      plays.map((play) => multipliedPoints(firstTry, multiplierFor('number-trail', level, play)));
    expect(points(size)).toEqual(unhelped);
    expect(points(Math.ceil(size / 2))).toEqual(helped);
  });
});

describe('multiplier rows (SCRUM-202)', () => {
  const rows: MultiplierRow[] = [
    { topic: 'add-subtract', levels: [2, 4], plays: [2, 3], multiplier: 0.5 },
    { topic: 'add-subtract', levels: [2, 4], plays: [4, null], multiplier: 0.25 },
  ];
  it('matches from-to ranges with both ends included', () => {
    expect(multiplierFor('add-subtract', 2, 2, rows)).toBe(0.5);
    expect(multiplierFor('add-subtract', 4, 3, rows)).toBe(0.5);
    expect(multiplierFor('add-subtract', 3, 4, rows)).toBe(0.25);
  });
  it('null = no end', () => {
    expect(multiplierFor('add-subtract', 3, 99, rows)).toBe(0.25);
    expect(multiplierFor('add-subtract', 3, 10_000, rows)).toBe(0.25);
  });
  it('no matching row = x1 (other level, play, topic)', () => {
    expect(multiplierFor('add-subtract', 3, 1, rows)).toBe(1);
    expect(multiplierFor('add-subtract', 1, 5, rows)).toBe(1);
    expect(multiplierFor('add-subtract', 5, 5, rows)).toBe(1);
    expect(multiplierFor('words', 3, 5, rows)).toBe(1);
    expect(multiplierFor('add-subtract', 3, 5, [])).toBe(1);
  });

  it('the table: easy levels 1, 1, 1/2, 1/2, then 1/4 for every later play', () => {
    const easy = [
      ['small-maths', [1, 2]],
      ['add-subtract', [1, 2, 3]],
      ['words', [1, 2]],
      ['pokemon-names', [1]], // SCRUM-395: 2 names
      ['matching-pairs', [1, 2, 3]], // SCRUM-324: repeat penalty only
      ['number-trail', [1, 2, 3, 4]], // SCRUM-413: repeat penalty only
    ] as const;
    for (const [topic, levels] of easy)
      for (const level of levels)
        expect(
          [1, 2, 3, 4, 5, 6, 20].map((play) => multiplierFor(topic, level, play)),
          `${topic} ${level}`,
        ).toEqual([1, 1, 0.5, 0.5, 0.25, 0.25, 0.25]);
  });
  it('the table: the top levels x1.5 first, then x1, never lower', () => {
    for (const [topic, level] of [
      ['small-maths', 3],
      ['add-subtract', 4],
      ['add-subtract', 5],
      ['multiply-divide', 1],
      ['multiply-divide', 2],
      ['words', 3],
      ['pokemon-names', 2], // SCRUM-395: 4 names
    ] as const)
      expect(
        [1, 2, 3, 4, 5, 6, 50].map((play) => multiplierFor(topic, level, play)),
        `${topic} ${level}`,
      ).toEqual([1.5, 1, 1, 1, 1, 1, 1]);
    // SCRUM-403: old Maths 4-7 is now two rows (Add & subtract 4-5, Multiply & divide 1-2).
    // SCRUM-413: + the two Number trail repeat rows.
    expect(MULTIPLIER_ROWS).toHaveLength(17);
  });
  it('levels outside the table stay x1', () => {
    expect(multiplierFor('small-maths', 4, 9)).toBe(1);
    expect(multiplierFor('add-subtract', 6, 1)).toBe(1);
    expect(multiplierFor('multiply-divide', 3, 1)).toBe(1);
    expect(multiplierFor('words', 4, 1)).toBe(1);
    expect(multiplierFor('matching-pairs', 4, 5)).toBe(1);
    expect(multiplierFor('number-trail', 5, 5)).toBe(1);
  });
  // SCRUM-262/241: Honey hunt, What comes next? and Word search have no row: always x1.
  it('Honey hunt, What comes next? and Word search: always x1', () => {
    for (const [topic, levels] of [
      ['honey-hunt', [1, 2]],
      ['what-comes-next', [1, 2, 3]],
      ['word-search', [1, 2, 3]],
    ] as const)
      for (const level of levels)
        expect(
          [1, 2, 3, 4, 5, 30].map((play) => multiplierFor(topic, level, play)),
          `${topic} ${level}`,
        ).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe('multiplied points', () => {
  it('9 first-try: 9 / 5 / 3 / 14 for x1 / x1/2 / x1/4 / x1.5', () => {
    expect(multipliedPoints(9, 1)).toBe(9);
    expect(multipliedPoints(9, 0.5)).toBe(5);
    expect(multipliedPoints(9, 0.25)).toBe(3);
    expect(multipliedPoints(9, 1.5)).toBe(14);
  });
  it('rounds up: 1 x 1/4 = 1; 0 stays 0; whole numbers stay exact up to 20 x 1.5', () => {
    expect(multipliedPoints(1, 0.25)).toBe(1);
    for (const m of [1, 0.5, 0.25, 1.5] as const) expect(multipliedPoints(0, m)).toBe(0);
    for (let n = 0; n <= 20; n++) {
      expect(multipliedPoints(n, 1.5)).toBe(Math.floor((n * 6 + 3) / 4));
      expect(multipliedPoints(n, 0.25)).toBe(Math.floor((n + 3) / 4));
    }
    expect(multipliedPoints(20, 1.5)).toBe(30);
  });
});

describe('play counts on the device', () => {
  afterEach(() => localStorage.clear());
  const day = '2026-11-20';
  it('counts per account, topic, level and day', () => {
    addPlay('password:kid', day, 'add-subtract', 3);
    addPlay('password:kid', day, 'add-subtract', 3);
    addPlay('password:kid', day, 'small-maths', 3);
    addPlay('google:Cub', day, 'add-subtract', 3);
    expect(playsToday('password:kid', day, 'add-subtract', 3)).toBe(2);
    expect(playsToday('password:kid', day, 'small-maths', 3)).toBe(1);
    expect(playsToday('password:kid', day, 'add-subtract', 2)).toBe(0);
    expect(playsToday('google:Cub', day, 'add-subtract', 3)).toBe(1);
    expect(playsToday('password:other', day, 'add-subtract', 3)).toBe(0);
    expect(JSON.parse(localStorage.getItem(PLAYS_KEY)!)['password:kid'].counts).toEqual({
      'add-subtract:3': 2,
      'small-maths:3': 1,
    });
  });
  // SCRUM-403: counts stored before the tree ("course:level") are never read: no topic id equals
  // an old course id, so an old count never applies to another game; a new play keeps the
  // record valid.
  it('old course keys are ignored: the new games start at 0', () => {
    localStorage.setItem(
      PLAYS_KEY,
      JSON.stringify({
        'password:kid': {
          day,
          counts: { 'logic:6': 4, 'english:1': 3, 'math:6': 5, 'small:1': 2 },
        },
      }),
    );
    for (const [topic, level] of [
      ['matching-pairs', 1],
      ['words', 1],
      ['multiply-divide', 1],
      ['small-maths', 1],
      ['honey-hunt', 1],
      ['add-subtract', 1],
      ['pokemon-names', 1],
    ] as const)
      expect(playsToday('password:kid', day, topic, level), `${topic} ${level}`).toBe(0);
    addPlay('password:kid', day, 'matching-pairs', 1);
    expect(playsToday('password:kid', day, 'matching-pairs', 1)).toBe(1);
    const stored = JSON.parse(localStorage.getItem(PLAYS_KEY)!);
    expect(stored['password:kid'].day).toBe(day);
    expect(stored['password:kid'].counts['matching-pairs:1']).toBe(1);
    expect(playsToday('password:kid', day, 'multiply-divide', 1)).toBe(0);
  });
  it('a new day starts at 0 and removes older days of every account', () => {
    addPlay('password:kid', day, 'add-subtract', 3);
    addPlay('google:Cub', day, 'add-subtract', 1);
    expect(playsToday('password:kid', '2026-11-21', 'add-subtract', 3)).toBe(0);
    addPlay('password:kid', '2026-11-21', 'add-subtract', 3);
    expect(playsToday('password:kid', '2026-11-21', 'add-subtract', 3)).toBe(1);
    expect(JSON.parse(localStorage.getItem(PLAYS_KEY)!)).toEqual({
      'password:kid': { day: '2026-11-21', counts: { 'add-subtract:3': 1 } },
    });
  });
  it('broken stored data counts as nothing', () => {
    localStorage.setItem(PLAYS_KEY, '{nope');
    expect(playsToday('password:kid', day, 'add-subtract', 3)).toBe(0);
    addPlay('password:kid', day, 'add-subtract', 3);
    expect(playsToday('password:kid', day, 'add-subtract', 3)).toBe(1);
  });
  it('account keys: username for password accounts, nickname for Google', () => {
    expect(playsAccountKey({ kind: 'password', username: 'kid', nickname: 'Cub' })).toBe(
      'password:kid',
    );
    expect(playsAccountKey({ kind: 'google', username: null, nickname: 'Cub' })).toBe('google:Cub');
  });
});

describe('the Slovak day', () => {
  it('changes at midnight in Bratislava (winter and summer time)', () => {
    expect(slovakDay(Date.parse('2026-11-20T22:59:59Z'))).toBe('2026-11-20');
    expect(slovakDay(Date.parse('2026-11-20T23:00:00Z'))).toBe('2026-11-21');
    expect(slovakDay(Date.parse('2026-06-15T21:59:59Z'))).toBe('2026-06-15');
    expect(slovakDay(Date.parse('2026-06-15T22:00:00Z'))).toBe('2026-06-16');
  });
  it("follows the server's day when the device clock is off, and still turns at midnight", () => {
    const now = Date.parse('2026-11-20T10:00:00Z');
    expect(playDay(now, 0)).toBe('2026-11-20');
    const shift = dayShift(now, '2026-11-21'); // device clock one day behind
    expect(shift).toBe(1);
    expect(playDay(now, shift)).toBe('2026-11-21');
    expect(playDay(Date.parse('2026-11-20T23:30:00Z'), shift)).toBe('2026-11-22');
    expect(dayShift(now, 'garbage')).toBe(0);
  });
});
