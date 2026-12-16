import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import type { PexesoSnapshot, Seat, SeatView } from '../../shared/roomsProtocol';

type RoomSnapshot = PexesoSnapshot;
import { copy } from '../i18n';
import DuoEndLines, { creatorGone, endHeadline, endNote, leavers, ranking } from './DuoEnd';

// SCRUM-439: the end screen of the game with friends: the ranking with shared places, the
// players who left, the headline per case and the line under the ranking.

afterEach(cleanup);

const en = copy.en;
const sk = copy.sk;
const seat = (n: Seat, o: Partial<SeatView> = {}): SeatView => ({
  seat: n,
  look: null,
  presence: 'here',
  pairs: 0,
  ready: false,
  race: null,
  ...o,
});
/** An ended room: `pairs[i]` for seat i+1 (null = left during the game, pairs in `seats`). */
function ended(pairs: (number | null)[], o: Partial<RoomSnapshot> = {}, leftPairs = 1) {
  const seats = pairs.map((p, i) =>
    seat((i + 1) as Seat, p === null ? { presence: 'left', pairs: leftPairs } : { pairs: p }),
  );
  return {
    game: 'pexeso',
    code: '3061',
    size: 6,
    set: 'classic',
    phase: 'ended',
    you: 1,
    seats,
    board: [],
    open: [],
    closing: false,
    turn: 1,
    result: {
      pairs: pairs.flatMap((p, i) => (p === null ? [] : [{ seat: (i + 1) as Seat, pairs: p }])),
    },
    ...o,
  } as RoomSnapshot;
}
const places = (r: RoomSnapshot) => ranking(r).map((x) => [x.seat, x.place]);

describe('ranking: most pairs first, then seat; equal pairs share the place (1, 1, 3)', () => {
  test('2 players', () => {
    expect(places(ended([2, 4]))).toEqual([
      [2, 1],
      [1, 2],
    ]);
    expect(places(ended([3, 3]))).toEqual([
      [1, 1],
      [2, 1],
    ]);
  });
  test('3 players: two tied at the top, the next is 3rd', () => {
    expect(places(ended([1, 3, 3]))).toEqual([
      [2, 1],
      [3, 1],
      [1, 3],
    ]);
  });
  test('4 players: all tied; two pairs of ties; one alone then three tied', () => {
    expect(places(ended([1, 1, 1, 1]))).toEqual([
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
    ]);
    expect(places(ended([1, 2, 1, 2]))).toEqual([
      [2, 1],
      [4, 1],
      [1, 3],
      [3, 3],
    ]);
    expect(places(ended([3, 1, 1, 1]))).toEqual([
      [1, 1],
      [2, 2],
      [3, 2],
      [4, 2],
    ]);
  });
  test('a player who left during the game has no place: listed under the ranking', () => {
    const r = ended([3, null, 2, 1], {}, 2);
    expect(places(r)).toEqual([
      [1, 1],
      [3, 2],
      [4, 3],
    ]);
    expect(leavers(r).map((v) => [v.seat, v.pairs])).toEqual([[2, 2]]);
  });
});

describe('headline', () => {
  test('alone on top: "You found the most pairs!"; tied on top with me: the draw; else neutral', () => {
    expect(endHeadline(en, ended([4, 2]))).toBe('You found the most pairs!');
    expect(endHeadline(en, ended([3, 3]))).toBe('Same number at the top: you win together!');
    expect(endHeadline(en, ended([2, 3, 3, 0]))).toBe('Well played, everyone!');
    expect(endHeadline(en, ended([1, 1, 1, 1], { you: 3 }))).toBe(
      'Same number at the top: you win together!',
    );
    expect(endHeadline(sk, ended([4, 2]))).toBe('Máš najviac dvojíc!');
    expect(endHeadline(sk, ended([2, 4]))).toBe('Výborne, hrali ste skvele!');
  });
});

describe('the line under the ranking', () => {
  test('the creator left (during the game or from the end screen) or cancelled: no new game here', () => {
    const r = ended([null, 3, 2], { you: 2 });
    expect(creatorGone(r, null)).toBe(true);
    expect(endNote(en, r, null)).toBe('The creator left. A new game is not possible here.');
    expect(endNote(sk, r, null)).toBe('Zakladateľ odišiel. Novú hru tu nezačneme.');
    expect(creatorGone(ended([2, 4], { you: 2 }), 'cancelled')).toBe(true);
    // Not for the creator himself; not while seat 1 is here.
    expect(creatorGone(ended([2, 4]), null)).toBe(false);
    expect(creatorGone(ended([2, 4], { you: 2 }), null)).toBe(false);
  });
  test('everyone else left; the others already wait in the waiting room; nothing', () => {
    expect(endNote(en, ended([2, 4]), 'left')).toBe('Everyone else left');
    const waiting = ended([2, 4], { you: 2, phase: 'waiting' });
    expect(endNote(en, waiting, null)).toBe('The others are in the waiting room.');
    expect(endNote(sk, waiting, null)).toBe('Ostatní sú v čakárni.');
    expect(endNote(en, ended([2, 4]), null)).toBe('');
  });
});

describe('the rendered ranking', () => {
  test('an ordered list, one readable sentence per player; my frame has the word; leavers under it', () => {
    const r = ended([2, 3, null, 3], { you: 4 }, 1);
    render(<DuoEndLines t={en} room={r} gone={null} noteId="n" />);
    const list = screen.getByRole('list', { name: 'Ranking' });
    expect(list.tagName).toBe('OL');
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringContaining('1st place: blue player, 3 pairs'),
      expect.stringContaining('1st place: you, green player, 3 pairs'),
      expect.stringContaining('3rd place: red player, 2 pairs'),
    ]);
    // The visible part (place badge, frame, pairs) is one image for nobody: the sentence says it.
    const items = [...list.querySelectorAll<HTMLElement>('.duo-rank')];
    expect(items.map((li) => [li.dataset.seat, li.dataset.place])).toEqual([
      ['2', '1'],
      ['4', '1'],
      ['1', '3'],
    ]);
    expect(items.map((li) => li.querySelector('.duo-rank-place')?.textContent)).toEqual([
      '1.',
      '1.',
      '3.',
    ]);
    expect(list.querySelectorAll('.seat-bear-you')).toHaveLength(1);
    expect(items[1].querySelector('.seat-bear-you')).toHaveTextContent('You');
    expect(items[1].querySelector('.duo-rank-row')).toHaveAttribute('aria-hidden', 'true');
    // The yellow player left during the game: below, faded, "left", no place.
    const left = document.querySelector<HTMLElement>('.duo-leavers')!;
    expect(left.tagName).toBe('UL');
    expect(left).toHaveTextContent('Yellow player, left, 1 pair');
    expect(left.querySelector('.seat-place')).toHaveAttribute('data-presence', 'left');
    expect(left.querySelector('.duo-rank-place')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
  test('Slovak sentences', () => {
    render(<DuoEndLines t={sk} room={ended([4, 1, null], {}, 1)} gone={null} noteId="n" />);
    const list = screen.getByRole('list', { name: 'Poradie' });
    expect(list).toHaveTextContent('1. miesto: ty, červený hráč, 4 dvojice');
    expect(list).toHaveTextContent('2. miesto: modrý hráč, 1 dvojica');
    expect(document.querySelector('.duo-leavers')).toHaveTextContent(
      'Žltý hráč, odišiel, 1 dvojica',
    );
    expect(document.querySelector('.duo-end-head')).toHaveTextContent('Máš najviac dvojíc!');
  });
});
