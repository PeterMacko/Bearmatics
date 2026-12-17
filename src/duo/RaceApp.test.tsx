import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  RoomEvent,
  RoomSnapshot,
  Seat,
  SeatView,
  TrailSnapshot,
} from '../../shared/roomsProtocol';
import App from '../App';
import type { RoomClientEvent } from '../rooms/roomClient';
import { fakeServer, reply } from '../testing/fakeServer';
import { openGamesForTwo } from '../testing/openCourse';
import { button } from '../testing/ui';
import { RACE_LINE_KEY } from './raceLine';
import { DUO_ROOM_KEY, RACE_CHECK_MS } from './useDuoState';

// SCRUM-448: Trail race with friends in the app on protocol v6, against a fake rooms client
// (the server's rules are tested in rooms/): the game choice, create, the level choice, a join
// landing on the race's address, the countdown, drawing and sending the solved line once, the
// frozen view, the reload restore rules, Back mid-race, the short end screen, StrictMode.

type Fake = {
  calls: string[];
  emit: (e: RoomClientEvent) => void;
  listeners: Set<(e: RoomClientEvent) => void>;
};
const h = vi.hoisted(() => ({ clients: [] as Fake[] }));
vi.mock('../rooms/lobbyClient', () => ({
  createLobbyClient: () => ({
    view: { status: 'open', games: [] },
    subscribe: () => () => {},
    close: () => {},
  }),
}));
vi.mock('../rooms/roomClient', () => ({
  createRoomClient: () => {
    const listeners = new Set<(e: RoomClientEvent) => void>();
    const fake: Fake = {
      calls: [],
      emit: (e) => [...listeners].forEach((fn) => fn(e)),
      listeners,
    };
    h.clients.push(fake);
    const log = (s: string) => () => void fake.calls.push(s);
    return {
      // SCRUM-456 (protocol 7): one create and one settings call for every game (logged as before).
      create: (
        game: string,
        s: { size?: number; set?: string; level?: number },
        isPublic: boolean,
      ) =>
        fake.calls.push(
          game === 'trail'
            ? `createTrail ${s.level}${isPublic ? ' public' : ''}`
            : `create ${s.size} ${s.set}`,
        ),
      join: (code: string) => fake.calls.push(`join ${code}`),
      setSettings: (s: object) => fake.calls.push(`settings ${JSON.stringify(s)}`),
      sendLine: (line: readonly number[]) => fake.calls.push(`line ${line.join(',')}`),
      flip: (i: number) => fake.calls.push(`flip ${i}`),
      playAgain: log('again'),
      start: log('start'),
      leave: log('leave'),
      close: log('close'),
      ping: () => {},
      subscribe: (fn: (e: RoomClientEvent) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      state: null,
      status: 'open',
      serverOffset: 0,
      serverNow: () => Date.now(),
    };
  },
}));

const client = () => h.clients[h.clients.length - 1];
/** SCRUM-457 rv-app #2: the read-only line is in parts (none breaks inside): match it whole. */
const readLine = (text: string) => (_: string, el: Element | null) =>
  !!el?.classList.contains('room-settings-line') && el.textContent === text;

// A 4×4 L1 puzzle: a snake through every row, numbers 1-5 on it (no walls).
const SNAKE = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12];
const PUZZLE = { size: 4 as const, clues: [0, 3, 4, 11, 12], walls: [] };
const GO = 1_000_000;

const seat = (n: Seat, o: Partial<SeatView> = {}): SeatView => ({
  seat: n,
  look: null,
  presence: 'here',
  pairs: 0,
  ready: true,
  race: null,
  ...o,
});
const race = (o: Partial<TrailSnapshot> = {}): TrailSnapshot => ({
  game: 'trail',
  code: '4711',
  phase: 'waiting',
  you: 1,
  seats: [seat(1), seat(2)],
  settings: { level: 9 },
  goAt: null,
  limitMs: 180_000,
  puzzle: null,
  mine: null,
  result: null,
  ...o,
});
const solving = (o: Partial<SeatView> = {}) =>
  ({ race: { state: 'solving', ms: null }, ...o }) as const;
const playing = (o: Partial<TrailSnapshot> = {}) =>
  race({
    phase: 'playing',
    goAt: GO,
    puzzle: PUZZLE,
    seats: [seat(1, solving()), seat(2, solving())],
    ...o,
  });
const send = (s: RoomSnapshot, ev?: RoomEvent) =>
  act(() => client().emit(ev ? { type: 'state', state: s, ev } : { type: 'state', state: s }));

let now = 1000;
const wait = (ms: number) => {
  now += ms;
  act(() => vi.advanceTimersByTime(ms));
};
beforeEach(() => {
  localStorage.removeItem('bearmatics-race-level'); // SCRUM-456: remembered level
  now = 1000;
  h.clients.length = 0;
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(GO + 5_000);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  localStorage.setItem('bearmatics-logic-demo-seen', '1');
  fakeServer(() => reply({ error: 'not_signed_in' }, 401));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const click = (el: Element) => fireEvent.click(el, { detail: 1 });
const heading = () => screen.getByRole('heading', { level: 2 });
const squares = () => [...document.querySelectorAll('.trail-square')];
/** Draws `line` (after its first square) with the arrow keys from the line's end. */
function drawByKeys(line: readonly number[]) {
  for (let i = 1; i < line.length; i++) {
    const d = line[i] - line[i - 1];
    const key = d === 1 ? 'ArrowRight' : d === -1 ? 'ArrowLeft' : d > 0 ? 'ArrowDown' : 'ArrowUp';
    act(() => void fireEvent.keyDown(document, { key }));
  }
}
function toRaceHub() {
  openGamesForTwo('en');
  wait(700);
  click(button('Trail race'));
  wait(700);
}

describe('create and the waiting room', () => {
  test('Trail race → its address and screen; Private creates a race at L1', () => {
    toRaceHub();
    expect(window.location.pathname).toBe('/en/games-for-two/trail-race');
    expect(document.querySelector('.duo-screen .eyebrow')).toHaveTextContent(
      'Trail race with friends',
    );
    click(button('Private'));
    expect(client().calls).toEqual(['createTrail 9']);
    send(race({ seats: [seat(1)] }));
    expect(heading()).toHaveTextContent('Your game code');
    expect(screen.getByRole('radio', { name: 'Level 1 · 4×4' })).toBeChecked();
    // SCRUM-449 (rv-app #3): a deliberate tap after the waiting room settled.
    wait(700);
    click(screen.getByRole('radio', { name: 'Level 3 · 6×6' }));
    expect(client().calls).toEqual(['createTrail 9', 'settings {"level":11}']);
    // SCRUM-449: the radios show the server's level only (it may ignore a change).
    expect(screen.getByRole('radio', { name: 'Level 1 · 4×4' })).toBeChecked();
    send(race({ settings: { level: 11 } }), { k: 'settings', settings: { level: 11 } });
    expect(screen.getByRole('radio', { name: 'Level 3 · 6×6' })).toBeChecked();
    // SCRUM-456 (Q6): the creator's level is remembered on this device.
    expect(localStorage.getItem('bearmatics-race-level')).toBe('11');
    // A change the server ignores: no snapshot, the radio stays (rv-app #7: 500 ms later).
    wait(600);
    click(screen.getByRole('radio', { name: 'Level 4 · 6×6 with walls' }));
    expect(client().calls.at(-1)).toBe('settings {"level":12}');
    expect(screen.getByRole('radio', { name: 'Level 3 · 6×6' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Level 4 · 6×6 with walls' })).not.toBeChecked();
    // Another snapshot (a player joins) still carries the server's level.
    send(race({ settings: { level: 11 }, seats: [seat(1), seat(2), seat(3)] }), {
      k: 'joined',
      seat: 3,
    });
    expect(screen.getByRole('radio', { name: 'Level 3 · 6×6' })).toBeChecked();
  });
  test('a joiner (keypad on the Pexeso screen) lands on the race address; the level is read-only', () => {
    openGamesForTwo('en');
    wait(700);
    click(button('Matching pairs'));
    wait(700);
    click(button('Join private game'));
    wait(700);
    for (const d of '4711') fireEvent.click(button(new RegExp(`^${d},`)), { detail: 0 });
    expect(client().calls).toEqual(['join 4711']);
    send(race({ you: 2, settings: { level: 10 } }));
    expect(window.location.pathname).toBe('/en/games-for-two/trail-race');
    expect(screen.queryAllByRole('radio')).toEqual([]);
    expect(screen.getByText(readLine('Level 2 · 4×4 with walls'))).toBeInTheDocument();
    send(race({ you: 2, settings: { level: 12 } }), { k: 'settings', settings: { level: 12 } });
    expect(screen.getByText(readLine('Level 4 · 6×6 with walls'))).toBeInTheDocument();
    expect(document.querySelector('.race-level-news')).toHaveTextContent('Level 4 chosen');
    // SCRUM-456: a joiner never saves the room's level.
    expect(localStorage.getItem('bearmatics-race-level')).toBeNull();
  });
});

describe('the race', () => {
  function startRace() {
    toRaceHub();
    click(button('Private'));
    send(race());
    send(race({ phase: 'countdown', goAt: GO + 9_000 }), { k: 'countdown' });
  }
  test('countdown without a board, then the board at go; a wrong full line is not sent; the solved one once', () => {
    startRace();
    expect(document.querySelector('.race-practice')).toHaveAttribute('data-phase', 'countdown');
    expect(squares()).toHaveLength(0);
    expect(document.querySelector('.race-countdown-value')).toHaveTextContent('3');
    wait(1_500);
    expect(document.querySelector('.race-countdown-value')).toHaveTextContent('2');
    send(playing({ goAt: GO + 9_000 }), { k: 'go' });
    expect(squares()).toHaveLength(16);
    expect(screen.queryByRole('button', { name: /next step|show me/i })).toBeNull();
    expect(document.querySelector('.race-said')).toHaveTextContent('Go! Draw the trail.');
    drawByKeys(SNAKE);
    expect(client().calls.filter((c) => c.startsWith('line'))).toEqual([`line ${SNAKE.join(',')}`]);
    expect(screen.getByText('Checking…')).toBeInTheDocument();
    // The server's `finished` for me: frozen with my time and the wait line.
    send(
      playing({
        goAt: GO + 9_000,
        mine: SNAKE,
        seats: [seat(1, { race: { state: 'finished', ms: 61_000 } }), seat(2, solving())],
      }),
      { k: 'finished', seat: 1, ms: 61_000 },
    );
    expect(screen.getByText('Waiting for the others…')).toBeInTheDocument();
    expect(document.querySelector('.race-my-time-value')).toHaveTextContent('1:01');
    expect(screen.queryByRole('button', { name: 'Start again' })).toBeNull();
    expect(sessionStorage.getItem(RACE_LINE_KEY)).toBeNull();
    // The other's finish is said and shown.
    send(
      playing({
        goAt: GO + 9_000,
        mine: SNAKE,
        seats: [
          seat(1, { race: { state: 'finished', ms: 61_000 } }),
          seat(2, { race: { state: 'finished', ms: 83_000 } }),
        ],
      }),
      { k: 'finished', seat: 2, ms: 83_000 },
    );
    expect(document.querySelector('.race-said')).toHaveTextContent('Blue player finished: 1:23');
    expect(document.querySelector('[data-seat="2"] .race-bear-state')).toHaveTextContent('✓ 1:23');
  });
  test('a solved line the server ignores: editable again after 3 s; the same line may go again (SCRUM-449)', () => {
    startRace();
    send(playing(), { k: 'go' });
    drawByKeys(SNAKE);
    expect(screen.getByText('Checking…')).toBeInTheDocument();
    wait(RACE_CHECK_MS);
    expect(screen.queryByText('Checking…')).toBeNull();
    expect(document.querySelector('.trail-square')).not.toHaveAttribute('aria-disabled');
    act(() => void fireEvent.keyDown(document, { key: 'Backspace' }));
    act(() => void fireEvent.keyDown(document, { key: 'ArrowLeft' }));
    // rv-app #1: the first send may have been lost: the redrawn line goes again.
    expect(client().calls.filter((c) => c.startsWith('line'))).toHaveLength(2);
    expect(screen.getByText('Checking…')).toBeInTheDocument();
  });
  describe('SCRUM-449 (rv-app #1): a solved line lost in a drop', () => {
    const lines = () => client().calls.filter((c) => c.startsWith('line'));
    const status = (s: 'open' | 'reconnecting') =>
      act(() => client().emit({ type: 'status', status: s }));
    test('lost send → sent again after the reconnect snapshot, once per connection', () => {
      startRace();
      send(playing(), { k: 'go' });
      drawByKeys(SNAKE);
      // Send #1 never reached the server (a half-open socket); the check time runs out.
      expect(lines()).toHaveLength(1);
      wait(RACE_CHECK_MS);
      expect(screen.queryByText('Checking…')).toBeNull();
      status('reconnecting');
      status('open');
      // The first state on the new socket: still solving → sent again, Checking.
      send(playing());
      expect(lines()).toEqual([`line ${SNAKE.join(',')}`, `line ${SNAKE.join(',')}`]);
      expect(screen.getByText('Checking…')).toBeInTheDocument();
      // Repeated identical snapshots (and after the check time) do not send it again.
      send(playing());
      wait(RACE_CHECK_MS);
      send(playing());
      send(playing());
      expect(lines()).toHaveLength(2);
      // Another reconnect: one more.
      status('reconnecting');
      status('open');
      send(playing());
      send(playing());
      expect(lines()).toHaveLength(3);
      // The server's `finished` ends it.
      send(playing({ mine: SNAKE, seats: [seat(1, { race: { state: 'finished', ms: 9_000 } })] }), {
        k: 'finished',
        seat: 1,
        ms: 9_000,
      });
      expect(screen.getByText('Waiting for the others…')).toBeInTheDocument();
      expect(lines()).toHaveLength(3);
    });
    test('a solving snapshot while my send is checking does not send it twice', () => {
      startRace();
      send(playing(), { k: 'go' });
      drawByKeys(SNAKE);
      send(playing(), { k: 'finished', seat: 2, ms: 3_000 });
      send(playing());
      expect(lines()).toHaveLength(1);
    });
    test('no drawing and no send while the connection is not open; the solved line goes once it is', () => {
      startRace();
      send(playing(), { k: 'go' });
      drawByKeys(SNAKE.slice(0, -1));
      status('reconnecting');
      // The board is locked: the last step does nothing, nothing is sent.
      act(() => void fireEvent.keyDown(document, { key: 'ArrowLeft' }));
      expect(squares().filter((s) => s.hasAttribute('data-on'))).toHaveLength(15);
      expect(document.querySelector('.trail-square')).toHaveAttribute('aria-disabled', 'true');
      expect(lines()).toHaveLength(0);
      status('open');
      send(playing());
      // Not solved: nothing to send; the board is open again.
      expect(lines()).toHaveLength(0);
      act(() => void fireEvent.keyDown(document, { key: 'ArrowLeft' }));
      expect(lines()).toEqual([`line ${SNAKE.join(',')}`]);
    });
  });
  test('Back mid-race asks first, then leaves (the hub list)', () => {
    startRace();
    send(playing(), { k: 'go' });
    click(button('Choose a game'));
    const dialog = screen.getByRole('dialog');
    wait(700);
    click(within(dialog).getAllByRole('button').at(-1)!);
    expect(client().calls).toContain('leave');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
  });
  test('the recap: ranked rows, Next game = again (SCRUM-449)', () => {
    startRace();
    send(playing(), { k: 'go' });
    send(
      race({
        phase: 'ended',
        goAt: GO,
        seats: [seat(1, { ready: false }), seat(2, { ready: false })],
        result: {
          times: [
            { seat: 1, state: 'dnf', ms: null },
            { seat: 2, state: 'finished', ms: 83_000 },
          ],
        },
      }),
      { k: 'timeup' },
    );
    const rows = [...document.querySelectorAll('.race-end-row .sr-only')].map((r) => r.textContent);
    expect(rows).toEqual(['1st place, blue player, 1:23', 'You, red player, didn’t finish']);
    expect(heading()).toHaveFocus();
    wait(700);
    expect(document.querySelector('.race-place-said')).toHaveTextContent(
      'You didn’t finish this time',
    );
    click(button('Next game'));
    expect(client().calls).toContain('again');
  });
  test('SCRUM-449 (5a): finishing by keys moves focus off the board to the heading', () => {
    startRace();
    send(playing({ goAt: GO + 9_000 }), { k: 'go' });
    drawByKeys(SNAKE);
    expect(document.activeElement).toHaveClass('trail-square');
    send(
      playing({
        goAt: GO + 9_000,
        mine: SNAKE,
        seats: [seat(1, { race: { state: 'finished', ms: 61_000 } }), seat(2, solving())],
      }),
      { k: 'finished', seat: 1, ms: 61_000 },
    );
    expect(document.querySelector('.race-practice')).toHaveAttribute('data-finished');
    expect(document.activeElement).toHaveClass('trail-title');
  });
  // SCRUM-457 rv-app #1: Next game on `ended`, then a blip; the creator changed the level and
  // started: the next countdown (another level) is shown, not dropped.
  test('a ready device that missed the waiting room follows the countdown with another level', () => {
    startRace();
    send(playing(), { k: 'go' });
    const ended = race({
      phase: 'ended',
      goAt: GO,
      seats: [seat(1, { ready: false }), seat(2, { ready: false })],
      result: {
        times: [
          { seat: 1, state: 'dnf', ms: null },
          { seat: 2, state: 'finished', ms: 83_000 },
        ],
      },
    });
    send(ended, { k: 'timeup' });
    wait(700);
    click(button('Next game'));
    send({ ...ended, seats: [seat(1, { ready: true }), seat(2, { ready: false })] });
    act(() => client().emit({ type: 'status', status: 'reconnecting' }));
    send(race({ phase: 'countdown', goAt: GO + 9_000, settings: { level: 12 } }), {
      k: 'countdown',
    });
    expect(document.querySelector('.race-practice')).toHaveAttribute('data-phase', 'countdown');
    expect(document.querySelector('.race-end-row')).toBeNull();
  });
  test('SCRUM-449: the creator left mid-race: the recap says so, no Next game, Back to menu', () => {
    toRaceHub();
    click(button('Join private game'));
    wait(700);
    for (const d of '4711') fireEvent.click(button(new RegExp(`^${d},`)), { detail: 0 });
    send(race({ you: 2 }));
    send(race({ you: 2, phase: 'countdown', goAt: GO + 3_000 }), { k: 'countdown' });
    send(playing({ you: 2 }), { k: 'go' });
    const gone = seat(1, { presence: 'left', ready: false });
    send(playing({ you: 2, seats: [gone, seat(2, solving()), seat(3, solving())] }), {
      k: 'left',
      seat: 1,
    });
    send(
      race({
        you: 2,
        phase: 'ended',
        goAt: GO,
        seats: [gone, seat(2, { ready: false }), seat(3, { ready: false })],
        result: {
          times: [
            { seat: 1, state: 'left', ms: null },
            { seat: 2, state: 'finished', ms: 40_000 },
            { seat: 3, state: 'finished', ms: 52_000 },
          ],
        },
      }),
      { k: 'end' },
    );
    expect(document.querySelector('.duo-again-wait')).toHaveTextContent(
      'The creator left. A new game is not possible here.',
    );
    expect(screen.queryByRole('button', { name: 'Next game' })).toBeNull();
    const back = within(document.querySelector('.summary')!).getByRole('button', {
      name: 'Back to menu',
    });
    expect(back).toHaveClass('primary');
    // The server cancels the room 2 min later: the recap stays.
    act(() => client().emit({ type: 'ended', reason: 'cancelled' }));
    expect(document.querySelectorAll('.race-end-row')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Next game' })).toBeNull();
  });
  test('SCRUM-449: only 1 player left in the countdown or mid-race: “Everyone else left”', () => {
    for (const phase of ['countdown', 'playing'] as const) {
      startRace();
      if (phase === 'playing') send(playing(), { k: 'go' });
      send(race({ phase: 'closed', goAt: GO }), { k: 'left', seat: 2 });
      expect(heading()).toHaveTextContent('Everyone else left');
      expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
      cleanup();
      h.clients.length = 0;
    }
  });
  test('SCRUM-449: everyone else left after the round: the recap stays, Next game unavailable', () => {
    startRace();
    send(playing(), { k: 'go' });
    const times = [
      { seat: 1, state: 'finished', ms: 20_000 },
      { seat: 2, state: 'finished', ms: 30_000 },
    ] as const;
    const seats = [seat(1, { ready: false }), seat(2, { ready: false })];
    send(race({ phase: 'ended', goAt: GO, seats, result: { times } }), { k: 'end' });
    send(race({ phase: 'closed', goAt: GO, seats, result: { times } }), { k: 'left', seat: 2 });
    expect(document.querySelectorAll('.race-end-row')).toHaveLength(2);
    expect(document.querySelector('.duo-again-wait')).toHaveTextContent('Everyone else left');
    expect(button('Next game')).toHaveAttribute('aria-disabled', 'true');
  });
  describe('SCRUM-449 QA F2: on the recap the others leave (the server keeps the room ended)', () => {
    const times = [
      { seat: 1, state: 'finished', ms: 20_000 },
      { seat: 2, state: 'finished', ms: 30_000 },
      { seat: 3, state: 'finished', ms: 40_000 },
    ] as const;
    const recap = (seats: SeatView[]) => {
      startRace();
      send(playing({ seats: [seat(1, solving()), seat(2, solving()), seat(3, solving())] }), {
        k: 'go',
      });
      const all = [1, 2, 3].map((n) => seat(n as Seat, { ready: false }));
      send(race({ phase: 'ended', goAt: GO, seats: all, result: { times } }), { k: 'end' });
      expect(button('Next game')).not.toHaveAttribute('aria-disabled');
      send(race({ phase: 'ended', goAt: GO, seats, result: { times } }), { k: 'left', seat: 3 });
    };
    test('every other seat left: “Everyone else left”, Next game unavailable (a tap does nothing), Back stays', () => {
      recap([
        seat(1, { ready: false }),
        seat(2, { ready: false, presence: 'left' }),
        seat(3, { ready: false, presence: 'left' }),
      ]);
      expect(document.querySelectorAll('.race-end-row')).toHaveLength(3);
      expect(document.querySelector('.duo-again-wait')).toHaveTextContent('Everyone else left');
      const next = button('Next game');
      expect(next).toHaveAttribute('aria-disabled', 'true');
      expect(next).toHaveAccessibleDescription('Everyone else left');
      wait(700);
      click(next);
      expect(client().calls).not.toContain('again');
      expect(
        within(document.querySelector('.summary')!).getByRole('button', { name: 'Choose a game' }),
      ).toBeInTheDocument();
    });
    test('one friend only away (the other left): Next game stays, no line', () => {
      recap([
        seat(1, { ready: false }),
        seat(2, { ready: false, presence: 'away' }),
        seat(3, { ready: false, presence: 'left' }),
      ]);
      expect(document.querySelector('.duo-again-wait')).toBeEmptyDOMElement();
      const next = button('Next game');
      expect(next).not.toHaveAttribute('aria-disabled');
      wait(700);
      click(next);
      expect(client().calls).toContain('again');
    });
  });
  test('SCRUM-449 QA F3: the board draws a tap 50 ms after it appears at go (no settle guard)', () => {
    startRace();
    send(playing(), { k: 'go' });
    wait(50);
    click(squares()[1]);
    expect(squares().filter((s) => s.hasAttribute('data-on'))).toHaveLength(2);
  });
});

describe('reload restore (sessionStorage per tab, room code + go)', () => {
  const PART = [0, 1, 2, 3, 7];
  test('the unfinished line comes back; the clock keeps the server go', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '4711');
    sessionStorage.setItem(RACE_LINE_KEY, JSON.stringify({ key: `4711:${GO}`, line: PART }));
    render(<App />);
    expect(client().calls).toEqual(['join 4711']);
    send(playing());
    expect(squares().filter((s) => s.hasAttribute('data-on'))).toHaveLength(PART.length);
    expect(screen.getByRole('timer')).toHaveTextContent('0:05 / 3:00');
  });
  test('another round, a broken line or junk: the start line', () => {
    for (const stored of [
      JSON.stringify({ key: `4711:${GO - 1}`, line: PART }),
      JSON.stringify({ key: `4711:${GO}`, line: [0, 5] }),
      '{nope',
    ]) {
      sessionStorage.setItem(DUO_ROOM_KEY, '4711');
      sessionStorage.setItem(RACE_LINE_KEY, stored);
      render(<App />);
      send(playing());
      expect(squares().filter((s) => s.hasAttribute('data-on'))).toHaveLength(1);
      cleanup();
    }
  });
  test('SCRUM-449 (rv-app #1): a restored solved line (reload before the server got it) is sent once, with Checking', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '4711');
    sessionStorage.setItem(RACE_LINE_KEY, JSON.stringify({ key: `4711:${GO}`, line: SNAKE }));
    render(<App />);
    send(playing());
    expect(squares().filter((s) => s.hasAttribute('data-on'))).toHaveLength(16);
    expect(client().calls.filter((c) => c.startsWith('line'))).toEqual([`line ${SNAKE.join(',')}`]);
    expect(screen.getByText('Checking…')).toBeInTheDocument();
    send(playing());
    send(playing());
    expect(client().calls.filter((c) => c.startsWith('line'))).toHaveLength(1);
  });
  test('finished before the reload: the same frozen view from `mine`', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '4711');
    render(<App />);
    send(
      playing({
        mine: SNAKE,
        seats: [seat(1, { race: { state: 'finished', ms: 4_000 } }), seat(2, solving())],
      }),
    );
    expect(squares().filter((s) => s.hasAttribute('data-on'))).toHaveLength(16);
    expect(screen.getByText('Waiting for the others…')).toBeInTheDocument();
  });
  test('StrictMode: one live client with one listener; the line survives the double mount', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '4711');
    sessionStorage.setItem(RACE_LINE_KEY, JSON.stringify({ key: `4711:${GO}`, line: PART }));
    const { unmount } = render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    expect(h.clients.slice(0, -1).every((c) => c.calls.includes('close'))).toBe(true);
    expect(client().listeners.size).toBe(1);
    send(playing());
    expect(squares().filter((s) => s.hasAttribute('data-on'))).toHaveLength(PART.length);
    unmount();
    expect(client().listeners.size).toBe(0);
  });
  test('the round ends: the stored line goes', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '4711');
    render(<App />);
    send(playing());
    drawByKeys(PART);
    expect(sessionStorage.getItem(RACE_LINE_KEY)).not.toBeNull();
    send(race({ phase: 'ended', goAt: GO, result: { times: [] } }), { k: 'timeup' });
    expect(sessionStorage.getItem(RACE_LINE_KEY)).toBeNull();
  });
});
