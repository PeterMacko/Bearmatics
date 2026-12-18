import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { copy } from '../i18n';
import type { TrailPuzzle } from '../logic/numberTrail';
import { format, parse, title } from '../routing/route';
import { gameName } from './PublicGames';
import { RaceBearRow, RaceClock, RaceCountdown, clockName, raceNote } from './RaceParts';
import RaceView, { finishNews, type RaceViewProps } from './RaceView';
import { clockText, countdownAt, offsetFromPong, raceElapsed, type RaceSeat } from './raceTime';

// SCRUM-448: the Trail race screens from props: names, the level block (creator radios vs the
// others' read-only line), the countdown from the server's go, the clock, the race bear row, the
// race board without help and the frozen view, the public list row and the address.

const en = copy.en;
const sk = copy.sk;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(100_000);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const seat = (n: 1 | 2 | 3 | 4, o: Partial<RaceSeat> = {}): RaceSeat => ({
  seat: n,
  look: null,
  presence: 'here',
  ready: true,
  race: { state: 'solving', ms: null },
  ...o,
});

// A 4×4 L1 puzzle: a snake through every row, numbers 1-5 on it (no walls).
const SNAKE = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12];
const PUZZLE: TrailPuzzle = {
  level: 9,
  size: 4,
  clues: [0, 3, 4, 11, 12],
  walls: [],
  solution: [],
};

describe('names (EN/SK, never "Zip")', () => {
  test('the game, its eyebrow and its address title', () => {
    expect(en.duo.race.title).toBe('Trail race');
    expect(sk.duo.race.title).toBe('Preteky na cestičke');
    const route = parse('/sk/games-for-two/trail-race');
    expect(route.screen).toEqual({ name: 'trail-race' });
    expect(format(route)).toBe('/sk/games-for-two/trail-race');
    expect(title(parse('/en/games-for-two/trail-race'), en)).toContain('Trail race with friends');
    const all = JSON.stringify([en.duo.race, sk.duo.race]);
    expect(all).not.toMatch(/zip/i);
  });
});

// SCRUM-456: the level block's tests moved to settings/RoomSettingsBlock.test.tsx (generic block).

describe('countdown and clock', () => {
  test('3, 2, 1, go from the server go time and the offset', () => {
    expect(countdownAt(10_000, 7_000)).toBe(3);
    expect(countdownAt(10_000, 8_000)).toBe(2);
    expect(countdownAt(10_000, 8_001)).toBe(2);
    expect(countdownAt(10_000, 9_500)).toBe(1);
    expect(countdownAt(10_000, 10_000)).toBe('go');
    expect(countdownAt(10_000, 10_999)).toBe('go');
    expect(countdownAt(10_000, 11_000)).toBeNull();
    // The server clock is 5 s ahead of this device: go at server 107 500 = local 102 500.
    render(<RaceCountdown t={en} goAt={107_500} offset={5_000} />);
    const value = () => document.querySelector('.race-countdown-value')?.textContent;
    expect(value()).toBe('3');
    act(() => vi.advanceTimersByTime(1_100));
    expect(value()).toBe('2');
    act(() => vi.advanceTimersByTime(1_000));
    expect(value()).toBe('1');
    expect(screen.getByRole('status')).toHaveTextContent('1');
    act(() => vi.advanceTimersByTime(1_000));
    expect(value()).toBe('Go!');
    // SCRUM-449 (rv-app #4): the visible "Go!" stays, but the countdown does not say it (the
    // race screen's polite line says "Go! Draw the trail." once).
    expect(screen.getByRole('status')).toHaveTextContent(/^$/);
    act(() => vi.advanceTimersByTime(1_100));
    expect(document.querySelector('.race-countdown')).toHaveAttribute('hidden');
  });
  test('the offset from a ping: half the round trip', () => {
    // Sent at local 1000, answered after 200 ms with server time 6100: server = local + 5000.
    expect(offsetFromPong(1000, 200, 6100)).toBe(5000);
  });
  test('m:ss, the limit and the accessible name; never past the limit', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(83_999)).toBe('1:23');
    expect(clockText(360_000)).toBe('6:00');
    expect(raceElapsed(1000, 500, 180_000)).toBe(0);
    expect(raceElapsed(1000, 999_999, 180_000)).toBe(180_000);
    expect(clockName(sk, 83_000, 180_000)).toBe('Čas 1:23 z 3:00');
    const onSay = vi.fn();
    render(<RaceClock t={en} goAt={100_000 - 83_000} offset={0} limitMs={180_000} onSay={onSay} />);
    const timer = screen.getByRole('timer');
    expect(timer).toHaveAttribute('aria-live', 'off');
    const button = within(timer).getByRole('button', { name: 'Time 1:23 of 3:00' });
    expect(button).toHaveTextContent('1:23 / 3:00');
    act(() => vi.advanceTimersByTime(1_000));
    expect(within(timer).getByRole('button')).toHaveAccessibleName('Time 1:24 of 3:00');
    fireEvent.click(within(timer).getByRole('button'));
    expect(onSay).toHaveBeenCalledWith('Time 1:24 of 3:00');
  });
});

describe('race bear row', () => {
  test('solving…, ✓ + time, didn’t finish, left, away ⏳; no turn glow', () => {
    render(
      <RaceBearRow
        t={en}
        you={1}
        seats={[
          seat(1),
          seat(2, { race: { state: 'finished', ms: 83_400 } }),
          seat(3, { race: { state: 'dnf', ms: null } }),
          seat(4, { presence: 'left' }),
        ]}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items.map((i) => i.querySelector('.race-bear-state')?.textContent ?? '')).toEqual([
      'solving…',
      '✓ 1:23',
      'didn’t finish',
      '',
    ]);
    expect(screen.getByRole('img', { name: 'You, red player, solving' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Blue player, finished, 1:23' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Green player, left' })).toBeInTheDocument();
    expect(document.querySelector('[data-turn]')).toBeNull();
    cleanup();
    render(<RaceBearRow t={sk} you={2} seats={[seat(1, { presence: 'away' }), seat(2)]} />);
    expect(screen.getByRole('img', { name: 'Červený hráč, rieši, preč' })).toBeInTheDocument();
    expect(document.querySelector('.seat-bear-wait')).toHaveTextContent('⏳');
    expect(raceNote(sk, seat(1, { race: { state: 'dnf', ms: null } }))).toBe('nestihnuté');
  });
  test('the finish news', () => {
    expect(finishNews(en, 'Blue player', 83_000)).toBe('Blue player finished: 1:23');
    expect(finishNews(sk, 'Modrý hráč', 83_000)).toBe('Modrý hráč je v cieli: 1:23');
  });
});

function view(over: Partial<RaceViewProps> = {}) {
  let line: readonly number[] = [0];
  const onLine = vi.fn((next: readonly number[]) => {
    line = next;
  });
  const props: RaceViewProps = {
    t: en,
    puzzle: PUZZLE,
    line: [0],
    latestLine: () => line,
    onLine,
    myMs: null,
    checking: false,
    timeUp: false,
    seats: [seat(1), seat(2)],
    you: 1,
    goAt: 100_000 - 5_000,
    offset: 0,
    limitMs: 180_000,
    conn: 'open',
    keysActive: true,
    headingRef: createRef(),
    news: null,
    ...over,
  };
  return { ...render(<RaceView {...props} />), onLine, props };
}

describe('race screen', () => {
  test('the one-player board and Start again, without Next step, Show me or the "?" balloon', () => {
    const { onLine } = view({ line: [0, 1, 2] });
    expect(screen.getByRole('group', { name: 'Number trail board' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /next step/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /show me/i })).toBeNull();
    expect(document.querySelector('.trail-balloon')).toBeNull();
    act(() => vi.advanceTimersByTime(5_000));
    expect(document.querySelector('.trail-balloon')).toBeNull();
    // The puzzle for the tests (data attributes): clues and walls.
    const section = document.querySelector('.race-practice');
    expect(section).toHaveAttribute('data-clues', '0,3,4,11,12');
    expect(section).toHaveAttribute('data-walls', '');
    fireEvent.click(screen.getByRole('button', { name: 'Start again' }), { detail: 0 });
    expect(onLine).toHaveBeenCalledWith([0]);
    // The arrow keys draw, as in one-player.
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(onLine).toHaveBeenLastCalledWith([0, 1]);
  });
  test('before go: no board, the countdown', () => {
    view({ puzzle: null, goAt: 101_500 });
    expect(screen.queryByRole('group', { name: 'Number trail board' })).toBeNull();
    expect(document.querySelector('.race-countdown-value')).toHaveTextContent('2');
  });
  test('checking: the line waits for the server (no drawing), "Checking…"', () => {
    view({ line: SNAKE, checking: true });
    expect(screen.getByText('Checking…')).toBeInTheDocument();
    for (const sq of document.querySelectorAll('.trail-square'))
      expect(sq).toHaveAttribute('aria-disabled', 'true');
  });
  test('finished: frozen board with my trail, my time big, "Waiting for the others…"', () => {
    const { onLine } = view({ line: SNAKE, myMs: 83_200, seats: [seat(1), seat(2)] });
    expect(document.querySelector('.race-practice')).toHaveAttribute('data-finished', 'true');
    expect(document.querySelector('.trail-board')).toHaveAttribute('data-solved', 'true');
    expect(document.querySelectorAll('.trail-square[data-on]')).toHaveLength(16);
    for (const sq of document.querySelectorAll('.trail-square'))
      expect(sq).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('button', { name: 'Start again' })).toBeNull();
    expect(document.querySelector('.race-my-time-value')).toHaveTextContent('1:23');
    expect(screen.getByText('Waiting for the others…')).toBeInTheDocument();
    // The clock stands on my time.
    act(() => vi.advanceTimersByTime(3_000));
    expect(screen.getByRole('timer')).toHaveTextContent('1:23 / 3:00');
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    fireEvent.click(document.querySelector('[data-square="5"]')!, { detail: 0 });
    expect(onLine).not.toHaveBeenCalled();
  });
  test('says the room news, the one "1 minute left" and the clock on demand', () => {
    const { rerender, props } = view({ goAt: 100_000 - 115_000 });
    const said = () => document.querySelector('.race-said')?.textContent;
    rerender(<RaceView {...props} news={{ seq: 1, text: 'Blue player finished: 1:23' }} />);
    expect(said()).toBe('Blue player finished: 1:23');
    act(() => vi.advanceTimersByTime(5_100));
    expect(said()).toBe('1 minute left');
    fireEvent.click(screen.getByRole('button', { name: /^Time 2:00 of 3:00$/ }));
    expect(said()).toBe('Time 2:00 of 3:00');
    rerender(<RaceView {...props} news={{ seq: 2, text: 'Time is up' }} />);
    expect(said()).toBe('Time is up');
  });
  test('SCRUM-449 (rv-app #6): "1 minute left" once per round, also after a new clock sample or a language change', () => {
    const { rerender, props } = view({ goAt: 100_000 - 118_000 });
    const said = () => document.querySelector('.race-said')?.textContent;
    act(() => vi.advanceTimersByTime(2_100));
    expect(said()).toBe('1 minute left');
    // Another player's finish is said after it.
    const news = { seq: 1, text: 'Blue player finished: 1:23' };
    rerender(<RaceView {...props} news={news} />);
    expect(said()).toBe('Blue player finished: 1:23');
    // Still in the warning window: a better clock sample (a reconnect's pong), then SK.
    rerender(<RaceView {...props} news={news} offset={300} />);
    act(() => vi.advanceTimersByTime(100));
    expect(said()).toBe('Blue player finished: 1:23');
    rerender(<RaceView {...props} t={sk} news={news} offset={300} />);
    act(() => vi.advanceTimersByTime(100));
    expect(said()).toBe('Blue player finished: 1:23');
    // A new round (another go) warns again.
    rerender(<RaceView {...props} news={news} goAt={-18_500} />);
    act(() => vi.advanceTimersByTime(100));
    expect(said()).toBe('1 minute left');
  });
  test('SCRUM-449 (rv-app #1): reconnecting: the board is locked and the keys do not draw', () => {
    const { onLine } = view({ line: [0, 1], conn: 'reconnecting' });
    expect(document.querySelector('.duo-wait-banner')).toHaveTextContent('Connecting again…');
    for (const sq of document.querySelectorAll('.trail-square'))
      expect(sq).toHaveAttribute('aria-disabled', 'true');
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: 'Start again' }), { detail: 0 });
    expect(onLine).not.toHaveBeenCalled();
  });
});

describe('public list row of a race', () => {
  test('the race name and level in the spoken name, "L3" shown instead of size/cards', () => {
    const game = {
      code: '3701',
      game: 'trail' as const,
      settings: { level: 11 as const },
      players: 2 as const,
    };
    expect(gameName(en, game)).toBe(
      'Join game 3 frog, 7 owl, 0 cat, 1 dog. Trail race, level 3, 2 of 4 players',
    );
    expect(gameName(sk, game)).toMatch(/^Pripojiť sa k hre .*\. Preteky na cestičke, úroveň 3, /);
  });
});

describe('Bear picks never picks Trail race', () => {
  test('the race is not a topic or game of the menu tree (Bear picks picks from those)', async () => {
    const { ALL_GAMES, TOPICS } = await import('../menuTree');
    const { gamesForAge } = await import('../bearPicks/picker');
    expect(TOPICS).not.toContain('trail-race');
    for (const age of [4, 5, 6, 7, 8, 9, 10])
      for (const g of gamesForAge(age)) expect(JSON.stringify(g)).not.toMatch(/race|duo/i);
    expect(JSON.stringify(ALL_GAMES)).not.toMatch(/race|duo/i);
  });
});
