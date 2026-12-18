import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  RoomEvent,
  RoomSnapshot,
  Seat,
  SeatView,
  TrailSnapshot,
  TrailTime,
} from '../../shared/roomsProtocol';
import App from '../App';
import type { RoomClientEvent } from '../rooms/roomClient';
import { fakeServer, reply, type Call } from '../testing/fakeServer';
import { button } from '../testing/ui';
import { DUO_ROOM_KEY } from './useDuoState';

// SCRUM-449 (AC10): race points for signed-in players, saved once per round on this device as a
// game with friends ('duo', size 6): fastest whole seconds (ties too) 2, everyone else still in
// the room 1 (didn't finish too; nobody finished: everyone 1), left nothing. Exactly one save per
// round: the two-message round end, the same end again, Next game, a reload on the recap and
// StrictMode save nothing more; a reload mid-race saves the round once (from the new start).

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
const PUZZLE = { size: 4 as const, clues: [0, 3, 4, 11, 12], walls: [] };
const GO = Date.now() - 5_000;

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
  seats: [seat(1), seat(2), seat(3)],
  settings: { level: 9 },
  goAt: null,
  limitMs: 180_000,
  puzzle: null,
  mine: null,
  result: null,
  ...o,
});
const solving = { race: { state: 'solving', ms: null } } as const;
const playing = (o: Partial<TrailSnapshot> = {}) =>
  race({
    phase: 'playing',
    goAt: GO,
    puzzle: PUZZLE,
    seats: [seat(1, solving), seat(2, solving), seat(3, solving)],
    ...o,
  });
const ended = (times: TrailTime[], o: Partial<TrailSnapshot> = {}) =>
  race({
    phase: 'ended',
    goAt: GO,
    seats: times.map((x) =>
      seat(x.seat, { ready: false, ...(x.state === 'left' && { presence: 'left' }) }),
    ),
    result: { times },
    ...o,
  });
const send = (s: RoomSnapshot, ev?: RoomEvent) =>
  act(() => client().emit(ev ? { type: 'state', state: s, ev } : { type: 'state', state: s }));
const fin = (seat: Seat, ms: number): TrailTime => ({ seat, state: 'finished', ms });
const dnf = (seat: Seat): TrailTime => ({ seat, state: 'dnf', ms: null });
const left = (seat: Seat): TrailTime => ({ seat, state: 'left', ms: null });

function signedIn(): Call[] {
  let total = 100;
  return fakeServer(({ path, body }) => {
    if (path === '/api/me')
      return reply({
        account: {
          kind: 'password',
          username: 'kid',
          nickname: 'Kid',
          look: { fur: 0, background: 0, head: 0, neck: 0, eyes: 0 },
          email: null,
          leaderboard: true,
        },
      });
    if (path === '/api/progress') return reply({ points: total });
    if (path === '/api/progress/lessons') return reply({ lessonId: 'e'.repeat(32) }, 201);
    if (path === '/api/progress/lessons/finish') {
      total += (body as { points: number }).points;
      return reply({ points: total, added: (body as { points: number }).points });
    }
    return reply({ error: 'not_found' }, 404);
  });
}
const starts = (calls: Call[]) => calls.filter((c) => c.path === '/api/progress/lessons');
const finishes = (calls: Call[]) => calls.filter((c) => c.path === '/api/progress/lessons/finish');
const settle = () => act(() => new Promise((r) => setTimeout(r, 60)));

beforeEach(() => {
  localStorage.removeItem('bearmatics-race-level'); // SCRUM-456: remembered level
  h.clients.length = 0;
  sessionStorage.clear();
  localStorage.setItem('bearmatics-logic-demo-seen', '1');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

/** Signed in, a race created (seat `you` = 1) or joined, its countdown and go. */
async function inRace(calls: Call[], you: Seat = 1) {
  render(<App />);
  await waitFor(() => expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeVisible());
  fireEvent.click(button('Games with friends'), { detail: 0 });
  fireEvent.click(button('Trail race'), { detail: 0 });
  fireEvent.click(button('Private'), { detail: 0 });
  send(race({ you }));
  send(race({ you, phase: 'countdown', goAt: GO }), { k: 'countdown' });
  await waitFor(() => expect(starts(calls)).toHaveLength(1));
  send(playing({ you }), { k: 'go' });
}

describe('points of a round (AC10)', () => {
  test.each([
    ['fastest alone', 1, [fin(1, 30_400), fin(2, 31_000), dnf(3)], 2],
    ['tied fastest in whole seconds', 2, [fin(1, 30_100), fin(2, 30_900), fin(3, 45_000)], 2],
    ['slower finisher', 3, [fin(1, 30_100), fin(2, 30_900), fin(3, 45_000)], 1],
    ['didn’t finish', 3, [fin(1, 30_100), fin(2, 30_900), dnf(3)], 1],
    ['nobody finished', 2, [dnf(1), dnf(2), left(3)], 1],
  ] as const)('%s → %s', async (_, you, times, points) => {
    const calls = signedIn();
    await inRace(calls, you);
    send(ended([...times], { you }), { k: 'end' });
    await waitFor(() => expect(finishes(calls)).toHaveLength(1));
    expect(starts(calls)[0].body).toEqual({ size: 6, kind: 'duo' });
    expect(finishes(calls)[0].body).toEqual({
      lessonId: 'e'.repeat(32),
      size: 6,
      kind: 'duo',
      points,
    });
    // As Pexeso's end screen: "+2 points" / "+1 point" on the recap.
    await waitFor(() =>
      expect(document.querySelector('.summary')).toHaveTextContent(
        points === 2 ? /\+2 points/ : /\+1 point/,
      ),
    );
    // Not a play of a Number trail level (no multipliers, no play counts).
    expect(localStorage.getItem('bearmatics-plays')).toBeNull();
  });

  test('one save per round: two-message end, the same end again, the others’ Next game, a second round saves again', async () => {
    const calls = signedIn();
    await inRace(calls, 1);
    const times = [fin(1, 20_000), fin(2, 25_000), fin(3, 26_000)];
    // The last finish comes as `finished` (still playing) and then `end`.
    send(
      playing({
        seats: [seat(1, { race: { state: 'finished', ms: 20_000 } }), seat(2, solving)],
      }),
      { k: 'finished', seat: 1, ms: 20_000 },
    );
    await settle();
    expect(finishes(calls)).toHaveLength(0);
    send(ended(times), { k: 'end' });
    await waitFor(() => expect(finishes(calls)).toHaveLength(1));
    send(ended(times));
    send(ended(times, { seats: [seat(1, { ready: false }), seat(2), seat(3)] }), {
      k: 'again',
      seat: 2,
    });
    await settle();
    expect(starts(calls)).toHaveLength(1);
    expect(finishes(calls)).toHaveLength(1);
    // Next game → the waiting room → round 2 (not fastest: 1 point), saved again.
    fireEvent.click(button('Next game'), { detail: 0 });
    expect(client().calls.at(-1)).toBe('again');
    send(race({ result: { times } }), { k: 'again', seat: 1 });
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Your game code');
    send(race({ phase: 'countdown', goAt: GO }), { k: 'countdown' });
    await waitFor(() => expect(starts(calls)).toHaveLength(2));
    send(playing(), { k: 'go' });
    send(ended([fin(1, 40_000), fin(2, 12_000), dnf(3)]), { k: 'end' });
    await waitFor(() => expect(finishes(calls)).toHaveLength(2));
    expect(finishes(calls)[1].body).toMatchObject({ points: 1 });
  });

  test('a reload on the recap saves nothing more; a reload mid-race saves the round once', async () => {
    const calls = signedIn();
    await inRace(calls, 2);
    // Reload mid-race (same tab): the room answers with the running round.
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBe('4711');
    cleanup();
    render(<App />);
    await waitFor(() => expect(client().calls).toEqual(['join 4711']));
    send(playing({ you: 2 }));
    await waitFor(() => expect(starts(calls)).toHaveLength(2));
    send(ended([fin(1, 9_000), fin(2, 8_000), dnf(3)], { you: 2 }), { k: 'end' });
    await waitFor(() => expect(finishes(calls)).toHaveLength(1));
    expect(finishes(calls)[0].body).toMatchObject({ points: 2 });
    // Reload on the recap: the ended round again, nothing new started or saved.
    cleanup();
    render(<App />);
    await waitFor(() => expect(client().calls).toEqual(['join 4711']));
    send(ended([fin(1, 9_000), fin(2, 8_000), dnf(3)], { you: 2 }));
    await waitFor(() => expect(document.querySelector('.race-end-row')).not.toBeNull());
    await settle();
    expect(starts(calls)).toHaveLength(2);
    expect(finishes(calls)).toHaveLength(1);
  });

  test('left mid-race (Back, Leave): nothing saved', async () => {
    const calls = signedIn();
    await inRace(calls, 2);
    fireEvent.click(
      within(screen.getByRole('navigation')).getByRole('button', { name: 'Choose a game' }),
      { detail: 0 },
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button').at(-1)!, { detail: 0 });
    expect(client().calls).toContain('leave');
    await settle();
    expect(finishes(calls)).toHaveLength(0);
  });

  test('my seat is “left” in the result (never 0 points sent): nothing saved', async () => {
    const calls = signedIn();
    await inRace(calls, 3);
    send(
      ended([fin(1, 9_000), fin(2, 8_000), left(3)], {
        you: 3,
        seats: [seat(1), seat(2), seat(3, { ready: false })],
      }),
      { k: 'end' },
    );
    await settle();
    expect(finishes(calls)).toHaveLength(0);
  });

  test('StrictMode: one start and one save', async () => {
    const calls = signedIn();
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeVisible());
    fireEvent.click(button('Games with friends'), { detail: 0 });
    fireEvent.click(button('Trail race'), { detail: 0 });
    fireEvent.click(button('Private'), { detail: 0 });
    send(race());
    send(race({ phase: 'countdown', goAt: GO }), { k: 'countdown' });
    send(playing(), { k: 'go' });
    send(ended([fin(1, 9_000), fin(2, 8_000), dnf(3)]), { k: 'end' });
    await waitFor(() => expect(finishes(calls)).toHaveLength(1));
    await settle();
    expect(starts(calls)).toHaveLength(1);
    expect(finishes(calls)[0].body).toMatchObject({ points: 1 });
  });

  test('signed out: a whole round sends no points requests; the sign-in hint shows', async () => {
    const calls = fakeServer(() => reply({ error: 'not_signed_in' }, 401));
    render(<App />);
    fireEvent.click(button('Games with friends'), { detail: 0 });
    fireEvent.click(button('Trail race'), { detail: 0 });
    fireEvent.click(button('Private'), { detail: 0 });
    send(race());
    send(race({ phase: 'countdown', goAt: GO }), { k: 'countdown' });
    send(playing(), { k: 'go' });
    send(ended([fin(1, 9_000), fin(2, 8_000), dnf(3)]), { k: 'end' });
    await settle();
    expect(calls.filter((c) => c.path.startsWith('/api/progress'))).toEqual([]);
    expect(document.querySelector('.summary')).not.toHaveTextContent(/\+\d point/);
  });
});
