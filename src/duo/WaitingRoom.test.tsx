import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { copy } from '../i18n';
import type { SeatNumber } from './seats';
import WaitingRoom, { canStart, seatNews, type WaitingSeat } from './WaitingRoom';

// SCRUM-434/438: the waiting room from props: the code, 4 places in seat order (mine with the
// word), Start for the creator (aria-disabled + hint with fewer than 2 ready players), the
// waiting line for the others, and the polite joined/left announcements.

let now = 1000;
const wait = (ms: number) => {
  now += ms;
  act(() => vi.advanceTimersByTime(ms));
};
beforeEach(() => {
  now = 1000;
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const seat = (n: SeatNumber, o: Partial<WaitingSeat> = {}): WaitingSeat => ({
  seat: n,
  look: null,
  presence: 'here',
  pairs: 0,
  ready: true,
  race: null,
  ...o,
});

function room(lang: 'en' | 'sk', over: Partial<Parameters<typeof WaitingRoom>[0]> = {}) {
  const onStart = vi.fn();
  const props = {
    t: copy[lang],
    code: '3061',
    tiles: (code: string) => <div data-testid="tiles">{code}</div>,
    publicGame: false,
    seats: [seat(1)] as readonly WaitingSeat[],
    you: 1 as SeatNumber,
    shownAt: 1,
    headingRef: createRef<HTMLHeadingElement>(),
    onStart,
    ...over,
  };
  const view = render(<WaitingRoom {...props} />);
  return {
    onStart,
    update: (o: Partial<typeof props>) => view.rerender(<WaitingRoom {...props} {...o} />),
  };
}
const startButton = (name = /^(Start|Začať)$/) => screen.getByRole('button', { name });
const places = () => screen.getAllByRole('listitem').map((li) => li.firstElementChild!);
const news = () => document.querySelector('.duo-seat-news')!.textContent;

describe('places', () => {
  test.each([
    ['en', ['You, red player', 'Blue player', 'Free place', 'Free place'], 'Players'],
    ['sk', ['Ty, červený hráč', 'Modrý hráč', 'Voľné miesto', 'Voľné miesto'], 'Hráči'],
  ] as const)('%s: 4 places in seat order; taken = bear, free = dotted', (lang, names, label) => {
    room(lang, { seats: [seat(1), seat(2)] });
    expect(screen.getByRole('list', { name: label })).toBeTruthy();
    expect(places().map((p) => p.getAttribute('aria-label'))).toEqual(names);
    expect(places().map((p) => p.getAttribute('data-empty'))).toEqual([null, null, 'true', 'true']);
    expect(screen.getByTestId('tiles').textContent).toBe('3061');
  });
  test('a joiner (seat 3): only seat 3 has the word; the code intro is size-neutral', () => {
    room('en', { you: 3, seats: [seat(1), seat(2), seat(3)] });
    expect(places().map((p) => p.getAttribute('aria-label'))).toEqual([
      'Red player',
      'Blue player',
      'You, yellow player',
      'Free place',
    ]);
    expect(document.querySelectorAll('.seat-bear-you')).toHaveLength(1);
    expect(places()[2].querySelector('.seat-bear-you')?.textContent).toBe('You');
    expect(
      screen.getByText('Tell your friends this code. They tap Join private game and type it.'),
    ).toBeTruthy();
  });
  test('after a game: a seat not back yet is greyed with ⏳ and "not back yet"', () => {
    room('en', { seats: [seat(1), seat(2, { ready: false })] });
    expect(places()[1].getAttribute('aria-label')).toBe('Blue player, not back yet');
    expect(places()[1].querySelector('.seat-bear-wait')).toBeTruthy();
  });
  test('the public line for a public room', () => {
    room('en', { publicGame: true });
    expect(screen.getByText('Your game is in the list of public games.')).toBeTruthy();
  });
});

describe('Start (creator) and the waiting line (others)', () => {
  test.each([
    ['en', 'Start', 'Wait for at least one friend'],
    ['sk', 'Začať', 'Počkaj aspoň na jedného kamaráta'],
  ] as const)(
    '%s: alone: aria-disabled (not disabled), the hint, a tap does nothing',
    (lang, name, hint) => {
      const { onStart } = room(lang);
      wait(700);
      const b = startButton();
      expect(b.textContent).toContain(name);
      expect(b.getAttribute('aria-disabled')).toBe('true');
      expect(b.hasAttribute('disabled')).toBe(false);
      expect(screen.getByText(hint)).toBeTruthy();
      fireEvent.click(b, { detail: 1 });
      fireEvent.click(b, { detail: 0 });
      expect(onStart).not.toHaveBeenCalled();
    },
  );
  test('2 ready players here: enabled, no hint; one start per tap', () => {
    const { onStart } = room('en', { seats: [seat(1), seat(2)] });
    wait(700);
    const b = startButton();
    expect(b.getAttribute('aria-disabled')).toBeNull();
    expect(screen.queryByText('Wait for at least one friend')).toBeNull();
    fireEvent.click(b, { detail: 1 });
    fireEvent.click(b, { detail: 2 });
    fireEvent.click(b, { detail: 1 });
    expect(onStart).toHaveBeenCalledTimes(1);
    wait(700);
    fireEvent.click(b, { detail: 1 });
    expect(onStart).toHaveBeenCalledTimes(2);
  });
  test('the rest of the tap that opened the room starts nothing; the keyboard always works', () => {
    const { onStart } = room('en', { seats: [seat(1), seat(2)] });
    fireEvent.click(startButton(), { detail: 1 });
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.click(startButton(), { detail: 0 });
    expect(onStart).toHaveBeenCalledTimes(1);
  });
  test('an away player or one not back yet does not count', () => {
    expect(canStart([seat(1), seat(2, { presence: 'away' })])).toBe(false);
    expect(canStart([seat(1), seat(2, { ready: false })])).toBe(false);
    expect(canStart([seat(1, { presence: 'away' }), seat(2)])).toBe(false);
    expect(canStart([seat(1), seat(3)])).toBe(true);
    expect(canStart([seat(1), seat(2), seat(3), seat(4)])).toBe(true);
  });
  test.each([
    ['en', 'Waiting for the creator to start…'],
    ['sk', 'Čakáme, kým hru spustí zakladateľ…'],
  ] as const)('%s: the others see the waiting line, no Start', (lang, line) => {
    room(lang, { you: 2, seats: [seat(1), seat(2)] });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(line)).toBeTruthy();
  });
  test('before the code arrives: "Getting a code…", no places', () => {
    room('en', { code: null, seats: null, you: null });
    expect(screen.getByText('Getting a code…')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('announcements (polite)', () => {
  test.each([
    ['en', 'Blue player joined', 'Blue player left', 'Yellow player joined. Green player joined'],
    [
      'sk',
      'Modrý hráč sa pripojil',
      'Modrý hráč odišiel',
      'Žltý hráč sa pripojil. Zelený hráč sa pripojil',
    ],
  ] as const)(
    '%s: joins and leaves of others; nothing for the first look or my own join',
    (lang, joined, left, two) => {
      const { update } = room(lang, { you: 2, seats: [seat(1), seat(2)] });
      const region = document.querySelector('.duo-seat-news')!;
      expect(region.getAttribute('role')).toBe('status');
      expect(region.getAttribute('aria-live')).toBe('polite');
      expect(news()).toBe('');
      update({ seats: [seat(1), seat(2), seat(3), seat(4)] });
      expect(news()).toBe(two);
      update({ seats: [seat(1), seat(2), seat(3), seat(4)].filter((s) => s.seat !== 3) });
      update({ seats: [seat(1)] });
      expect(news()).not.toContain(joined);
      // Direct pairs.
      const t = copy[lang];
      expect(seatNews(t, [seat(1)], [seat(1), seat(2)], 1)).toBe(joined);
      expect(seatNews(t, [seat(1), seat(2)], [seat(1)], 1)).toBe(left);
      expect(seatNews(t, [seat(1)], [seat(1), seat(2)], 2)).toBe('');
      expect(seatNews(t, [seat(1), seat(2)], [seat(1), seat(2, { presence: 'left' })], 1)).toBe(
        left,
      );
    },
  );
});
