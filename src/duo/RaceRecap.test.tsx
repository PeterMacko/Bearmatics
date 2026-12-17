import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Seat, SeatView, TrailSnapshot, TrailTime } from '../../shared/roomsProtocol';
import { copy } from '../i18n';
import RaceEndLines, { RACE_PLACE_SAID_MS, racePlaceSaid } from './RaceEnd';
import { racePoints, rankRace } from './raceRank';

// SCRUM-449: the race recap: the ranking by whole seconds with shared places, didn't finish and
// left after the finishers, the read-out rows (EN/SK), my place said politely, the cup, and the
// end-screen line of Pexeso (the creator left: no new game here).

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const en = copy.en;
const sk = copy.sk;
const fin = (seat: Seat, ms: number): TrailTime => ({ seat, state: 'finished', ms });
const dnf = (seat: Seat): TrailTime => ({ seat, state: 'dnf', ms: null });
const left = (seat: Seat): TrailTime => ({ seat, state: 'left', ms: null });
const places = (times: TrailTime[]) => rankRace(times).map((r) => [r.seat, r.place, r.fastest]);

describe('rankRace: whole seconds, equal seconds share a place (1, 1, 3)', () => {
  test('ties in whole seconds (61.2 s and 61.9 s are both 1:01); seat order inside a tie', () => {
    expect(places([fin(1, 75_000), fin(2, 61_900), fin(3, 61_200), fin(4, 80_999)])).toEqual([
      [2, 1, true],
      [3, 1, true],
      [1, 3, false],
      [4, 4, false],
    ]);
    // Seat order is for display only: the other order in gives the same places.
    expect(places([fin(3, 61_200), fin(2, 61_900)])).toEqual([
      [2, 1, true],
      [3, 1, true],
    ]);
  });
  test('a tie below the top: 1, 2, 2, 4', () => {
    expect(places([fin(1, 10_000), fin(2, 20_100), fin(3, 20_800), fin(4, 30_000)])).toEqual([
      [1, 1, true],
      [2, 2, false],
      [3, 2, false],
      [4, 4, false],
    ]);
  });
  test('finishers, then didn’t finish, then left (no place), whatever the input order', () => {
    const rows = rankRace([left(1), dnf(2), fin(3, 90_000), dnf(4)]);
    expect(rows.map((r) => [r.seat, r.state, r.place, r.ms])).toEqual([
      [3, 'finished', 1, 90_000],
      [2, 'dnf', null, null],
      [4, 'dnf', null, null],
      [1, 'left', null, null],
    ]);
  });
  test('all didn’t finish: no places, nobody fastest', () => {
    expect(places([dnf(1), dnf(2), dnf(3)])).toEqual([
      [1, null, false],
      [2, null, false],
      [3, null, false],
    ]);
  });
  test('all left but one; a single finisher', () => {
    expect(places([left(1), left(2), fin(3, 5_000)])).toEqual([
      [3, 1, true],
      [1, null, false],
      [2, null, false],
    ]);
    expect(places([fin(2, 999)])).toEqual([[2, 1, true]]);
  });
});

describe('racePoints (AC10): fastest (ties) 2, the others still there 1, nobody finished 1, left 0', () => {
  const times = [fin(1, 61_200), fin(2, 61_900), fin(3, 70_000), dnf(4)];
  test.each([
    [1, 2],
    [2, 2],
    [3, 1],
    [4, 1],
  ] as const)('seat %s → %s', (you, points) => expect(racePoints(times, you)).toBe(points));
  test('nobody finished: everyone present 1; left and not in the result 0', () => {
    const none = [dnf(1), dnf(2), left(3)];
    expect([1, 2, 3, 4].map((you) => racePoints(none, you))).toEqual([1, 1, 0, 0]);
  });
  test('a finished player who left after the round keeps the result (its time counts)', () => {
    expect(racePoints([fin(1, 3_000), fin(2, 4_000)], 1)).toBe(2);
  });
});

const seat = (n: Seat, o: Partial<SeatView> = {}): SeatView => ({
  seat: n,
  look: null,
  presence: 'here',
  pairs: 0,
  ready: false,
  race: null,
  ...o,
});
function ended(times: TrailTime[], o: Partial<TrailSnapshot> = {}): TrailSnapshot {
  return {
    game: 'trail',
    code: '4711',
    phase: 'ended',
    you: 1,
    seats: times.map((x) => seat(x.seat, x.state === 'left' ? { presence: 'left' } : {})),
    settings: { level: 9 },
    goAt: 1_000,
    limitMs: 180_000,
    puzzle: null,
    mine: null,
    result: { times },
    ...o,
  };
}

describe('the rendered recap', () => {
  test('one ordered list; a sentence per row; place badges; cup on the fastest; You marked', () => {
    const r = ended([fin(1, 83_400), fin(2, 61_200), fin(3, 61_800), dnf(4)], { you: 3 });
    render(<RaceEndLines t={en} room={r} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('The race is over');
    const list = screen.getByRole('list', { name: 'Ranking' });
    expect(list.tagName).toBe('OL');
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.querySelector('.sr-only')?.textContent),
    ).toEqual([
      '1st place, blue player, 1:01',
      '1st place, you, yellow player, 1:01',
      '3rd place, red player, 1:23',
      'Green player, didn’t finish',
    ]);
    const items = [...list.querySelectorAll<HTMLElement>('.race-end-row')];
    expect(items.map((li) => li.querySelector('.duo-rank-place')?.textContent ?? null)).toEqual([
      '1.',
      '1.',
      '3.',
      null,
    ]);
    expect(items.map((li) => !!li.querySelector('.race-cup'))).toEqual([true, true, false, false]);
    expect(items.map((li) => li.querySelector('.race-end-time')?.textContent)).toEqual([
      '1:01',
      '1:01',
      '1:23',
      'didn’t finish',
    ]);
    expect(list.querySelectorAll('.seat-bear-you')).toHaveLength(1);
    expect(items[1].querySelector('.seat-bear-you')).toHaveTextContent('You');
    items.forEach((li) =>
      expect(li.querySelector('.duo-rank-row')).toHaveAttribute('aria-hidden', 'true'),
    );
  });
  test('left rows last (no place, no time), faded; a finisher who left later keeps the time', () => {
    const r = ended([fin(1, 30_000), left(2), dnf(3)], { you: 3 });
    const seats = [seat(1, { presence: 'left' }), seat(2, { presence: 'left' }), seat(3)];
    render(<RaceEndLines t={en} room={{ ...r, seats }} />);
    const rows = [...document.querySelectorAll<HTMLElement>('.race-end-row')];
    expect(rows.map((li) => [li.dataset.seat, li.dataset.state])).toEqual([
      ['1', 'finished'],
      ['3', 'dnf'],
      ['2', 'left'],
    ]);
    expect(rows.map((li) => li.querySelector('.sr-only')?.textContent)).toEqual([
      '1st place, red player, 0:30, left',
      'You, yellow player, didn’t finish',
      'Blue player, left',
    ]);
    expect(rows[2].querySelector('.seat-place')).toHaveAttribute('data-presence', 'left');
    // The frame says "left" itself (as Pexeso's); no second word, no time.
    expect(rows[2].querySelector('.race-end-time')).toBeNull();
    expect(rows[2].querySelector('.duo-rank-row')).toHaveTextContent('left');
  });
  test('Slovak rows and the polite place line (gender-neutral)', () => {
    vi.useFakeTimers();
    const r = ended([fin(1, 61_000), fin(2, 83_000), dnf(3), left(4)], { you: 2 });
    render(<RaceEndLines t={sk} room={r} />);
    const list = screen.getByRole('list', { name: 'Poradie' });
    expect([...list.querySelectorAll('.race-end-row .sr-only')].map((s) => s.textContent)).toEqual([
      '1. miesto, červený hráč, 1:01',
      '2. miesto, ty, modrý hráč, 1:23',
      'Žltý hráč, nestihnuté',
      'Zelený hráč, odišiel',
    ]);
    const said = document.querySelector('.race-place-said')!;
    expect(said).toHaveAttribute('role', 'status');
    expect(said).toHaveTextContent('');
    act(() => void vi.advanceTimersByTime(RACE_PLACE_SAID_MS));
    expect(said).toHaveTextContent('Tvoje miesto: 2. (1:23)');
  });
  test('the place line: EN ordinals, didn’t finish, nothing for a leaver', () => {
    const rows = rankRace([fin(1, 61_000), fin(2, 83_000), dnf(3), left(4)]);
    expect(racePlaceSaid(en, rows, 1)).toBe('You are 1st: 1:01');
    expect(racePlaceSaid(en, rows, 2)).toBe('You are 2nd: 1:23');
    expect(racePlaceSaid(en, rows, 3)).toBe('You didn’t finish this time');
    expect(racePlaceSaid(sk, rows, 3)).toBe('Tentoraz nestihnuté');
    expect(racePlaceSaid(en, rows, 4)).toBe('');
  });
  test('the line under it: the creator left (as Pexeso), everyone else left, the others wait', () => {
    const r = ended([left(1), fin(2, 5_000), fin(3, 6_000)], { you: 2 });
    const { unmount } = render(<RaceEndLines t={en} room={r} noteId="n" />);
    expect(document.getElementById('n')).toHaveTextContent(
      'The creator left. A new game is not possible here.',
    );
    unmount();
    const mine = ended([fin(1, 5_000), fin(2, 6_000)], { you: 1 });
    const second = render(<RaceEndLines t={en} room={mine} gone="left" noteId="n" />);
    expect(document.getElementById('n')).toHaveTextContent('Everyone else left');
    second.unmount();
    const waiting = { ...mine, phase: 'waiting' as const };
    render(<RaceEndLines t={sk} room={waiting} shown={mine} noteId="n" />);
    expect(document.getElementById('n')).toHaveTextContent('Ostatní sú v čakárni.');
    // The frozen round still shows (not the waiting room's empty result).
    expect(document.querySelectorAll('.race-end-row')).toHaveLength(2);
  });
});
