// SCRUM-368 / SCRUM-437: the room rules for 2-4 players (pure), with fake time and a seeded board.
import { describe, expect, it } from 'vitest';
import {
  newGame,
  PEXESO_CLOSE_MS,
  PEXESO_SETS,
  SET_PICTURES,
  type PexesoSet,
} from '../src/logic/pexeso';
import {
  ROOM_ABANDONED_MS,
  ROOM_AWAY_MS,
  ROOM_CLOSE_MS,
  ROOM_CREATOR_GONE_MS,
  ROOM_EMPTY_MS,
  ROOM_MAX_AGE_MS,
  ROOM_WAIT_MS,
  ROOMS_PROTOCOL_VERSION,
  type Seat,
} from '../shared/roomsProtocol';
import {
  admit,
  connect,
  createRoom,
  disconnect,
  flip,
  isExpired,
  isRoomState,
  leave,
  nextDeadline,
  nextTurn,
  playAgain,
  reconcile,
  seatOf,
  seatsTaken,
  snapshot,
  start,
  tick,
  type RoomState,
  type Step,
} from './room';

const PX6 = { game: 'pexeso', settings: { size: 6, set: 'classic' } } as const;
const T0 = 1_800_000_000_000;
const TABS = ['tabaaaaaaaaaaaa1', 'tabbbbbbbbbbbbb2', 'tabccccccccccccc3', 'tabdddddddddddd4'];
const [A, B, C, D] = TABS;
const E = 'tabeeeeeeeeeeee5';
const LOOK = { fur: 7, background: 0, head: 5, neck: 1, eyes: 3 };

/** Deterministic rng (a different board per seed). */
function seeded(seed = 1): () => number {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}

const must = (s: Step): RoomState => {
  if (!s.state) throw new Error('room deleted');
  return s.state;
};

/** A waiting room with `n` seats connected (seat 1 created with LOOK, the rest guests). */
function waitingWith(n: number, size: 6 | 10 | 15 = 6, set: PexesoSet = 'classic'): RoomState {
  let s = createRoom('1234', { game: 'pexeso', settings: { size, set } }, A, T0, false, LOOK);
  s = must(connect(s, 1, A));
  for (let k = 1; k < n; k++) s = must(connect(s, (k + 1) as Seat, TABS[k]));
  return s;
}

/** A started game with `n` players (all here). */
function started(n = 2, size: 6 | 10 | 15 = 6, seed = 1, set: PexesoSet = 'classic'): RoomState {
  return must(start(waitingWith(n, size, set), 1, seeded(seed)));
}

/** Index pairs of the board: [[a, b], ...] for every picture. */
function pairsOf(s: RoomState): [number, number][] {
  const cards = s.game!.cards;
  const seen = new Map<string, number>();
  const out: [number, number][] = [];
  cards.forEach((p, i) => {
    if (seen.has(p)) out.push([seen.get(p)!, i]);
    else seen.set(p, i);
  });
  return out;
}

/** Two cards that are not a pair (and not found). */
function missOf(s: RoomState): [number, number] {
  const free = s.game!.cards.map((_, i) => i).filter((i) => !s.game!.found[i]);
  const a = free[0];
  const b = free.find((i) => s.game!.cards[i] !== s.game!.cards[a])!;
  return [a, b];
}

function miss(s: RoomState, seat: Seat, now: number): RoomState {
  const [a, b] = missOf(s);
  s = must(flip(s, seat, a, now));
  s = must(flip(s, seat, b, now));
  return must(tick(s, now + ROOM_CLOSE_MS));
}

const pair = (s: RoomState, seat: Seat, [a, b]: [number, number]) =>
  must(flip(must(flip(s, seat, a, T0)), seat, b, T0));

/** Finish a game: the seat on turn takes all remaining pairs. */
function finishAll(s: RoomState): RoomState {
  for (const p of pairsOf(s)) if (!s.game!.found[p[0]]) s = pair(s, s.turn, p);
  return s;
}

const seatsOf = (s: RoomState) => snapshot(s, 1).seats;

describe('room: waiting room, seats by join order (AC1, AC6)', () => {
  it('create: seat 1 with its look, waiting, no board, ready', () => {
    const s = waitingWith(1, 10);
    expect(s.phase).toBe('waiting');
    expect(s.game).toBeNull();
    expect(snapshot(s, 1)).toEqual({
      code: '1234',
      game: 'pexeso',
      settings: { size: 10, set: 'classic' },
      phase: 'waiting',
      you: 1,
      seats: [{ seat: 1, look: LOOK, presence: 'here', pairs: 0, ready: true, race: null }],
      board: [],
      open: [],
      closing: false,
      turn: 1,
      result: null,
    });
  });

  it('joins take the lowest free seat in join order; each is announced with its seat', () => {
    let s = waitingWith(1);
    for (const [k, tab] of [B, C, D].entries()) {
      expect(admit(s, tab, T0)).toEqual({ kind: 'seat', seat: k + 2 });
      const r = connect(s, (k + 2) as Seat, tab, k === 1 ? LOOK : null);
      expect(r.ev).toEqual({ k: 'joined', seat: k + 2 });
      s = must(r);
    }
    expect(seatsOf(s).map((x) => [x.seat, x.look])).toEqual([
      [1, LOOK],
      [2, null],
      [3, LOOK],
      [4, null],
    ]);
    // 5th = full
    expect(admit(s, E, T0)).toEqual({ kind: 'full' });
    // seat 2 leaves: its seat is free and the next joiner takes it (lowest free seat)
    const l = leave(s, 2, T0 + 1);
    expect(l.ev).toEqual({ k: 'left', seat: 2 });
    s = must(l);
    expect(seatsOf(s).map((x) => x.seat)).toEqual([1, 3, 4]);
    expect(admit(s, E, T0)).toEqual({ kind: 'seat', seat: 2 });
    s = must(connect(s, 2, E));
    expect(seatsOf(s).map((x) => x.seat)).toEqual([1, 2, 3, 4]);
    expect(seatsOf(s)[1].look).toBeNull();
    expect(seatsTaken(s)).toBe(4);
  });

  it('a rejoin with the same tab id gets its own seat back in every phase; keeps the first look', () => {
    let s = waitingWith(3);
    expect(admit(s, C, T0)).toEqual({ kind: 'seat', seat: 3 });
    s = must(disconnect(s, 3, T0 + 1));
    const back = connect(s, 3, C, LOOK);
    expect(back.ev).toEqual({ k: 'back', seat: 3 });
    expect(seatOf(must(back), 3)!.look).toBeNull(); // first look (guest) kept
    s = must(start(must(back), 1, seeded()));
    for (const [k, tab] of TABS.slice(0, 3).entries())
      expect(admit(s, tab, T0)).toEqual({ kind: 'seat', seat: k + 1 });
    expect(seatOf(must(connect(s, 1, A, null)), 1)!.look).toEqual(LOOK);
    s = finishAll(s);
    expect(s.phase).toBe('ended');
    expect(admit(s, B, T0)).toEqual({ kind: 'seat', seat: 2 });
    s = must(leave(s, 2, T0));
    // left seats come back too (to watch; presence stays left)
    expect(admit(s, B, T0)).toEqual({ kind: 'seat', seat: 2 });
    expect(seatOf(must(connect(s, 2, B)), 2)).toMatchObject({ left: true, present: true });
  });

  it('any join after Start is full (playing, ended, closed)', () => {
    let s = started(2);
    expect(admit(s, E, T0)).toEqual({ kind: 'full' });
    s = finishAll(s);
    expect(admit(s, E, T0)).toEqual({ kind: 'full' });
    expect(admit(must(leave(started(2), 2, T0)), E, T0)).toEqual({ kind: 'full' });
  });

  it('nobody can flip in the waiting room', () => {
    const s = waitingWith(4);
    for (const seat of [1, 2, 3, 4] as const) expect(flip(s, seat, 0, T0).changed).toBe(false);
  });

  it('the creator leaving the waiting room cancels it; the creator only disconnecting = away', () => {
    const s = waitingWith(3);
    expect(leave(s, 1, T0)).toEqual({ state: null, changed: true, gone: 'cancelled' });
    const away = disconnect(s, 1, T0 + 5);
    expect(away.ev).toEqual({ k: 'away', seat: 1 });
    expect(seatsOf(must(away))[0].presence).toBe('away');
    expect(isExpired(must(away), T0 + ROOM_WAIT_MS - 1)).toBe(false);
  });

  it('a non-creator away 10 min in the waiting room loses the seat (left, freed)', () => {
    let s = must(disconnect(waitingWith(3), 2, T0 + 1000));
    expect(nextDeadline(s)).toBe(T0 + ROOM_WAIT_MS); // the wait ends first here
    // after Play again the wait is new: the away timer fires first
    s = { ...s, waitSince: T0 + 5000 };
    expect(nextDeadline(s)).toBe(T0 + 1000 + ROOM_AWAY_MS);
    const r = tick(s, T0 + 1000 + ROOM_AWAY_MS);
    expect(r.ev).toEqual({ k: 'left', seat: 2 });
    expect(seatsOf(must(r)).map((x) => x.seat)).toEqual([1, 3]);
  });

  it('the waiting room expires after 10 min without Start (creator connected or not)', () => {
    const s = waitingWith(3);
    expect(nextDeadline(s)).toBe(T0 + ROOM_WAIT_MS);
    expect(admit(s, E, T0 + ROOM_WAIT_MS - 1)).toEqual({ kind: 'seat', seat: 4 });
    expect(admit(s, E, T0 + ROOM_WAIT_MS)).toEqual({ kind: 'expired' });
    expect(tick(s, T0 + ROOM_WAIT_MS)).toEqual({ state: null, changed: true, gone: 'expired' });
    const asleep = must(disconnect(s, 1, T0 + 30_000));
    expect(nextDeadline(asleep)).toBe(T0 + ROOM_WAIT_MS);
    expect(tick(asleep, T0 + 5 * 60_000).state).toBe(asleep);
  });

  it('SCRUM-371: a creator who never connected loses the code after 60 s', () => {
    expect(ROOM_ABANDONED_MS).toBe(60_000);
    const never = createRoom('1234', PX6, A, T0);
    expect(nextDeadline(never)).toBe(T0 + ROOM_ABANDONED_MS);
    expect(admit(never, B, T0 + ROOM_ABANDONED_MS - 1)).toEqual({ kind: 'seat', seat: 2 });
    expect(admit(never, B, T0 + ROOM_ABANDONED_MS)).toEqual({ kind: 'expired' });
  });
});

describe('room: start (AC2, AC9)', () => {
  it('only seat 1, only in the waiting room, only with >= 2 seats ready and here; else ignored', () => {
    const one = waitingWith(1);
    expect(start(one, 1, seeded())).toEqual({ state: one, changed: false });
    const two = waitingWith(2);
    expect(start(two, 2, seeded())).toEqual({ state: two, changed: false });
    // seat 2 away: only 1 ready + here
    const away = must(disconnect(two, 2, T0));
    expect(start(away, 1, seeded()).changed).toBe(false);
    for (const n of [2, 3, 4]) {
      const r = start(waitingWith(n), 1, seeded());
      expect(r.ev).toEqual({ k: 'start' });
      const s = must(r);
      expect(s.phase).toBe('playing');
      expect(s.turn).toBe(1);
      expect(s.game!.cards).toHaveLength(12);
      expect(seatsOf(s)).toHaveLength(n);
      expect(start(s, 1, seeded()).changed).toBe(false); // not again while playing
    }
  });

  it('a seat that is ready but away stays in the game (skipped while away)', () => {
    let s = must(disconnect(waitingWith(3), 3, T0));
    s = must(start(s, 1, seeded()));
    expect(seatsOf(s).map((x) => [x.seat, x.presence])).toEqual([
      [1, 'here'],
      [2, 'here'],
      [3, 'away'],
    ]);
  });

  it('a fresh board of the size and set; Classic deals as newGame', () => {
    for (const size of [6, 10, 15] as const)
      expect(started(2, size, 5).game!.cards).toEqual(newGame(size, seeded(5)).cards);
  });
});

describe('room: turns in seat order (AC5)', () => {
  it('uses the same close delay as single-player Pexeso (1.5 s)', () => {
    expect(ROOM_CLOSE_MS).toBe(PEXESO_CLOSE_MS);
  });

  it('a miss passes 1 -> 2 -> 3 -> 4 -> 1; a pair keeps the turn and counts for that seat', () => {
    let s = started(4);
    const order: Seat[] = [];
    for (let k = 0; k < 5; k++) {
      order.push(s.turn);
      s = miss(s, s.turn, T0 + k * 2000);
    }
    expect(order).toEqual([1, 2, 3, 4, 1]);
    expect(s.turn).toBe(2);
    const p = pairsOf(s)[0];
    const first = flip(s, 2, p[0], T0);
    expect(first.ev).toEqual({ k: 'flip', i: p[0], seat: 2 });
    const second = flip(must(first), 2, p[1], T0);
    expect(second.ev).toEqual({ k: 'pair', seat: 2 });
    s = must(second);
    expect(s.turn).toBe(2);
    expect(seatsOf(s).map((x) => x.pairs)).toEqual([0, 1, 0, 0]);
    for (const you of [1, 2, 3, 4] as const)
      expect(snapshot(s, you).board[p[0]]).toMatchObject({ found: true, by: 2 });
  });

  it('a miss: both cards stay open 1.5 s, then close and the turn passes (event turn)', () => {
    let s = started(3);
    const [a, b] = missOf(s);
    s = must(flip(s, 1, a, T0 + 2000));
    const m = flip(s, 1, b, T0 + 2100);
    expect(m.ev).toEqual({ k: 'miss', seat: 1 });
    s = must(m);
    expect(snapshot(s, 3)).toMatchObject({ open: [a, b], closing: true, turn: 1 });
    expect(nextDeadline(s)).toBe(T0 + 3600);
    expect(tick(s, T0 + 3599).changed).toBe(false);
    const closed = tick(s, T0 + 3600);
    expect(closed.ev).toEqual({ k: 'turn', seat: 2 });
    expect(snapshot(must(closed), 2)).toMatchObject({ open: [], closing: false, turn: 2 });
  });

  it('taps from seats not on turn, during the close delay, on open/found cards are ignored', () => {
    let s = started(4);
    for (const seat of [2, 3, 4] as const)
      expect(flip(s, seat, 0, T0)).toEqual({ state: s, changed: false });
    const [a, b] = pairsOf(s)[0];
    s = must(flip(s, 1, a, T0));
    expect(flip(s, 1, a, T0).changed).toBe(false);
    s = must(flip(s, 1, b, T0));
    expect(flip(s, 1, b, T0).changed).toBe(false);
    for (const i of [-1, 12, 1.5, Number.NaN]) expect(flip(s, 1, i, T0).changed).toBe(false);
    const [c, d] = missOf(s);
    s = must(flip(must(flip(s, 1, c, T0)), 1, d, T0));
    const other = s.game!.cards.findIndex((_, i) => !s.game!.found[i] && i !== c && i !== d);
    expect(flip(s, 1, other, T0).changed).toBe(false);
    expect(flip(s, 2, other, T0).changed).toBe(false);
  });

  it('skips away and left seats', () => {
    let s = started(4);
    s = must(disconnect(s, 2, T0));
    s = must(leave(s, 3, T0));
    expect(nextTurn(s, 1)).toBe(4);
    s = miss(s, 1, T0);
    expect(s.turn).toBe(4);
    s = miss(s, 4, T0);
    expect(s.turn).toBe(1);
    // back: seat 2 is in the rotation again
    const back = connect(s, 2, B);
    expect(back.ev).toEqual({ k: 'back', seat: 2 });
    s = miss(must(back), 1, T0);
    expect(s.turn).toBe(2);
  });

  it('the player on turn goes away with 1 open card: it closes and the turn passes at once', () => {
    let s = started(3);
    const [a] = missOf(s);
    s = must(flip(s, 1, a, T0));
    const r = disconnect(s, 1, T0 + 10);
    expect(r.ev).toEqual({ k: 'away', seat: 1 });
    s = must(r);
    expect(snapshot(s, 2)).toMatchObject({ turn: 2, open: [], closing: false });
    expect(snapshot(s, 2).board.every((c) => c === null)).toBe(true);
  });

  it('the player on turn goes away during a shown miss: the miss closes first, then the turn passes', () => {
    let s = started(3);
    const [a, b] = missOf(s);
    s = must(flip(must(flip(s, 1, a, T0)), 1, b, T0));
    s = must(disconnect(s, 1, T0 + 100));
    expect(snapshot(s, 2)).toMatchObject({ turn: 1, open: [a, b], closing: true });
    const r = tick(s, T0 + ROOM_CLOSE_MS);
    expect(r.ev).toEqual({ k: 'turn', seat: 2 });
    expect(snapshot(must(r), 2)).toMatchObject({ turn: 2, open: [], closing: false });
  });

  it('everyone else away: the turn stays with the player; the first one back gets a lost turn', () => {
    let s = started(3);
    s = must(disconnect(s, 2, T0));
    s = must(disconnect(s, 3, T0));
    s = miss(s, 1, T0);
    expect(s.turn).toBe(1); // nobody to pass to
    // now seat 1 goes away too: nobody plays, the turn stays on seat 1
    s = must(disconnect(s, 1, T0 + 10));
    expect(s.turn).toBe(1);
    s = must(connect(s, 3, C));
    expect(s.turn).toBe(3);
  });

  it('left: keeps the found marks, never gets turns; < 2 not left = closed', () => {
    let s = started(3);
    const p = pairsOf(s)[0];
    s = pair(s, 1, p);
    s = miss(s, 1, T0);
    const r = leave(s, 1, T0 + 5);
    expect(r.ev).toEqual({ k: 'left', seat: 1 });
    s = must(r);
    expect(s.phase).toBe('playing');
    expect(snapshot(s, 2).board[p[0]]).toMatchObject({ found: true, by: 1 });
    expect(seatsOf(s)[0]).toMatchObject({ seat: 1, presence: 'left', pairs: 1 });
    s = miss(s, 2, T0);
    expect(s.turn).toBe(3);
    s = miss(s, 3, T0);
    expect(s.turn).toBe(2);
    const last = leave(s, 3, T0 + 9);
    expect(last.ev).toEqual({ k: 'left', seat: 3 });
    s = must(last);
    expect(s.phase).toBe('closed');
    expect(flip(s, 2, 0, T0).changed).toBe(false);
  });

  it('away for 10 min during a game counts as leaving', () => {
    let s = must(disconnect(started(2), 2, T0 + 5000));
    expect(nextDeadline(s)).toBe(T0 + 5000 + ROOM_AWAY_MS);
    expect(tick(s, T0 + 5000 + ROOM_AWAY_MS - 1).changed).toBe(false);
    const r = tick(s, T0 + 5000 + ROOM_AWAY_MS);
    expect(r.ev).toEqual({ k: 'left', seat: 2 });
    s = must(r);
    expect(s.phase).toBe('closed');
    expect(seatsOf(s)[1].presence).toBe('left');
  });

  it('never sends hidden card faces or tab ids to clients', () => {
    let s = started(4, 15);
    const [a] = missOf(s);
    s = must(flip(s, 1, a, T0));
    const view = snapshot(s, 2);
    expect(view.board.filter((c) => c !== null)).toEqual([{ p: s.game!.cards[a], found: false }]);
    const text = JSON.stringify([1, 2, 3, 4].map((y) => snapshot(s, y as Seat)));
    for (const p of new Set(s.game!.cards))
      if (p !== s.game!.cards[a]) expect(text).not.toContain(`"${p}"`);
    for (const t of TABS) expect(text).not.toContain(t);
  });
});

describe('room: end and Play again (AC7)', () => {
  it('end: result = pairs per seat that played to the end; everyone not ready yet', () => {
    let s = started(3);
    const ps = pairsOf(s);
    s = pair(s, 1, ps[0]);
    s = miss(s, 1, T0);
    s = pair(s, 2, ps[1]);
    s = pair(s, 2, ps[2]);
    s = miss(s, 2, T0);
    s = must(leave(s, 3, T0)); // seat 3 left: not in the result
    expect(s.turn).toBe(1);
    for (const p of ps.slice(3)) s = pair(s, 1, p);
    expect(s.phase).toBe('ended');
    expect(snapshot(s, 2).result).toEqual({
      pairs: [
        { seat: 1, pairs: 4 },
        { seat: 2, pairs: 2 },
      ],
    });
    expect(seatsOf(s).map((x) => x.ready)).toEqual([false, false, false]);
  });

  it('creator first: back to waiting with the same seats; the others join with Play again; Start again', () => {
    let s = finishAll(started(4));
    const result = s.result;
    const r = playAgain(s, 1, T0 + 60_000);
    expect(r.ev).toEqual({ k: 'again', seat: 1 });
    s = must(r);
    expect(s.phase).toBe('waiting');
    expect(snapshot(s, 2).result).toEqual(result); // kept until Start
    expect(snapshot(s, 2).board).toEqual([]);
    expect(seatsOf(s).map((x) => [x.seat, x.ready, x.pairs])).toEqual([
      [1, true, 0],
      [2, false, 0],
      [3, false, 0],
      [4, false, 0],
    ]);
    expect(playAgain(s, 1, T0).changed).toBe(false); // twice = nothing
    s = must(playAgain(s, 3, T0 + 61_000));
    expect(seatsOf(s)[2].ready).toBe(true);
    // a full room after Play again: a new joiner is full
    expect(admit(s, E, T0 + 62_000)).toEqual({ kind: 'full' });
    // Start: seats 2 and 4 did not press: freed
    const st = start(s, 1, seeded(9));
    expect(st.ev).toEqual({ k: 'start' });
    s = must(st);
    expect(seatsOf(s).map((x) => x.seat)).toEqual([1, 3]);
    expect(s).toMatchObject({ phase: 'playing', turn: 1, result: null, played: 2 });
  });

  it('non-creator first: stays ended with his ready true; the creator then opens the waiting room', () => {
    let s = finishAll(started(3));
    s = must(playAgain(s, 2, T0));
    expect(s.phase).toBe('ended');
    expect(seatsOf(s).map((x) => x.ready)).toEqual([false, true, false]);
    s = must(playAgain(s, 1, T0 + 1000));
    expect(s.phase).toBe('waiting');
    expect(seatsOf(s).map((x) => x.ready)).toEqual([true, true, false]);
    expect(must(start(s, 1, seeded())).phase).toBe('playing');
  });

  it('after Play again free seats can be joined again (fresh joiner = ready); left seats are freed', () => {
    let s = started(4);
    s = must(leave(s, 2, T0));
    s = finishAll(s);
    s = must(playAgain(s, 1, T0 + 1000));
    expect(seatsOf(s).map((x) => x.seat)).toEqual([1, 3, 4]);
    expect(admit(s, E, T0 + 1000)).toEqual({ kind: 'seat', seat: 2 });
    s = must(connect(s, 2, E));
    expect(seatsOf(s)[1]).toMatchObject({ seat: 2, ready: true, presence: 'here' });
  });

  it('creator never presses: the room ends by the empty/2 h timers; the creator leaving the end = cancelled', () => {
    const s = finishAll(started(3));
    expect(playAgain(s, 2, T0).state?.phase).toBe('ended');
    expect(leave(s, 1, T0)).toEqual({ state: null, changed: true, gone: 'cancelled' });
    // creator away 10 min on the end screen: cancelled too
    const away = must(disconnect(s, 1, T0 + 100));
    expect(tick(away, T0 + 100 + ROOM_AWAY_MS)).toEqual({
      state: null,
      changed: true,
      gone: 'cancelled',
    });
    // a non-creator leaving the end screen: stays, marked left, the result stays
    const l = must(leave(s, 2, T0));
    expect(l.phase).toBe('ended');
    expect(seatsOf(l)[1].presence).toBe('left');
    expect(l.result).toEqual(s.result);
  });

  it('review #3: a creator who left mid-game and came back to watch cannot cancel the end screen (leave = no change)', () => {
    let s = started(3);
    s = must(leave(s, 1, T0)); // the creator leaves mid-game: marked left, the game goes on
    expect(s.phase).toBe('playing');
    s = must(connect(s, 1, A)); // the same tab comes back to watch
    expect(seatsOf(s)[0].presence).toBe('left');
    s = finishAll(s);
    expect(s.phase).toBe('ended');
    // Back on the end screen: no cancel, nothing changes, the others keep their result
    expect(leave(s, 1, T0 + 10)).toEqual({ state: s, changed: false });
    // the same for a non-creator who left and came back
    let t = must(leave(started(3), 2, T0));
    t = must(connect(t, 2, B));
    expect(leave(t, 2, T0 + 1)).toEqual({ state: t, changed: false });
    // a plain disconnect of the left creator keeps the room ended
    expect(must(disconnect(s, 1, T0 + 20)).phase).toBe('ended');
  });

  it('review #4: a game that ends with the creator left closes 2 min after the end (cancelled); Play again there is no change; the alarm is the earliest deadline', () => {
    expect(ROOM_CREATOR_GONE_MS).toBe(2 * 60_000);
    let s = started(3);
    s = must(leave(s, 1, T0)); // the creator leaves mid-game
    // the others finish the game at T0 + 5000
    for (const p of pairsOf(s))
      if (!s.game!.found[p[0]])
        s = must(flip(must(flip(s, s.turn, p[0], T0 + 5000)), s.turn, p[1], T0 + 5000));
    expect(s.phase).toBe('ended');
    expect(s.endBy).toBe(T0 + 5000 + ROOM_CREATOR_GONE_MS);
    expect(nextDeadline(s)).toBe(T0 + 5000 + ROOM_CREATOR_GONE_MS);
    // the others keep their end screen; their Play again changes nothing (no write, no broadcast)
    expect(playAgain(s, 2, T0 + 6000)).toEqual({ state: s, changed: false });
    expect(playAgain(s, 3, T0 + 6000)).toEqual({ state: s, changed: false });
    expect(tick(s, T0 + 5000 + ROOM_CREATOR_GONE_MS - 1)).toEqual({ state: s, changed: false });
    expect(tick(s, T0 + 5000 + ROOM_CREATOR_GONE_MS)).toEqual({
      state: null,
      changed: true,
      gone: 'cancelled',
    });
    // the alarm is still the earliest deadline: a room near its 2 h max age ends by that first
    const old = { ...s, created: s.endBy! - ROOM_MAX_AGE_MS - 1000 };
    expect(nextDeadline(old)).toBe(s.endBy! - 1000);
    // ... and the end-of-life deadline beats a later away timer
    const away = must(disconnect(s, 2, T0 + 5500));
    expect(nextDeadline(away)).toBe(s.endBy);
    // a game that ends with the creator still in it gets no such deadline
    const normal = finishAll(started(3));
    expect(normal.endBy).toBeUndefined();
    expect(must(playAgain(normal, 1, T0)).phase).toBe('waiting');
  });

  it('the creator leaving the waiting room after a game cancels it; the wait there is 10 min again', () => {
    let s = must(playAgain(finishAll(started(2)), 1, T0 + 30 * 60_000));
    expect(leave(s, 1, T0 + 30 * 60_000)).toMatchObject({ state: null, gone: 'cancelled' });
    expect(nextDeadline(s)).toBe(T0 + 30 * 60_000 + ROOM_WAIT_MS);
    expect(isExpired(s, T0 + 30 * 60_000 + ROOM_WAIT_MS - 1)).toBe(false);
    expect(tick(s, T0 + 30 * 60_000 + ROOM_WAIT_MS)).toMatchObject({
      state: null,
      gone: 'expired',
    });
    // a non-creator leaving that waiting room frees the seat and drops him from the result
    s = must(playAgain(finishAll(started(3)), 1, T0));
    s = must(leave(s, 3, T0));
    expect(seatsOf(s).map((x) => x.seat)).toEqual([1, 2]);
    expect(s.result!.pairs.map((p) => p.seat)).not.toContain(3);
  });

  it('play again only after the end (or in the waiting room for a seat not ready)', () => {
    expect(playAgain(started(2), 1, T0).changed).toBe(false);
    expect(playAgain(waitingWith(2), 2, T0).changed).toBe(false); // already ready
  });
});

describe('SCRUM-391: the card set of the room', () => {
  it('the server deals only the set pictures (6, 10, 15); every seat is told the set', () => {
    for (const set of PEXESO_SETS)
      for (const size of [6, 10, 15] as const) {
        const s = started(3, size, 7, set);
        const kinds = new Set(s.game!.cards);
        expect(kinds.size).toBe(size);
        for (const p of kinds) expect(SET_PICTURES[set]).toContain(p);
        for (const you of [1, 2, 3] as const)
          expect(snapshot(s, you).settings).toEqual({ size, set });
        // Play again + Start keeps the set
        const again = must(start(must(playAgain(finishAll(s), 1, T0)), 1, seeded(3)));
        // (only seat 1 is ready after the creator's Play again: start needs 2)
        expect(again.phase).toBe('waiting');
        const two = must(playAgain(must(playAgain(finishAll(s), 1, T0)), 2, T0));
        const next = must(start(two, 1, seeded(3)));
        for (const p of next.game!.cards) expect(SET_PICTURES[set]).toContain(p);
      }
  });
});

describe('SCRUM-472: the 60 characters in a room', () => {
  it('seeded deals use only the 60, each twice, and all 60 turn up on 15-pair boards', () => {
    const dealt = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) {
      const { cards } = started(2, 15, seed * 31, 'pokemon').game!;
      expect(cards).toHaveLength(30);
      const kinds = new Set(cards);
      expect(kinds.size).toBe(15);
      for (const p of kinds) {
        expect(SET_PICTURES.pokemon).toContain(p);
        expect(cards.filter((c) => c === p)).toHaveLength(2);
        dealt.add(p);
      }
    }
    expect(SET_PICTURES.pokemon).toHaveLength(60);
    expect([...dealt].sort()).toEqual([...SET_PICTURES.pokemon].sort());
  });
});

describe('room: presence, expiry, storage', () => {
  it('reconcile marks seats without a socket as away (after a restart)', () => {
    const s = reconcile(started(3), new Set<Seat>([1, 3]), T0 + 10);
    expect(seatsOf(s).map((x) => x.presence)).toEqual(['here', 'away', 'here']);
    expect(seatOf(s, 2)!.awaySince).toBe(T0 + 10);
  });

  it('a disconnect of an already away seat changes nothing', () => {
    const s = must(disconnect(started(2), 2, T0));
    expect(disconnect(s, 2, T0 + 1).changed).toBe(false);
  });

  it('is deleted 10 min after everybody disconnected, and at most 2 h after creation', () => {
    let s = started(2);
    s = must(disconnect(must(disconnect(s, 1, T0 + 5000)), 2, T0 + 6000));
    expect(s.emptySince).toBe(T0 + 6000);
    expect(tick(s, T0 + 6000 + ROOM_EMPTY_MS).state).toBeNull();
    expect(nextDeadline(started(2))).toBe(T0 + ROOM_MAX_AGE_MS);
    expect(tick(started(2), T0 + ROOM_MAX_AGE_MS).state).toBeNull();
    expect(admit(started(2), A, T0 + ROOM_MAX_AGE_MS)).toEqual({ kind: 'expired' });
  });

  it('stores only room data and per seat tab id, look, presence, pairs, ready (no names/addresses)', () => {
    const s = started(2);
    expect(Object.keys(s).sort()).toEqual(
      [
        'closeAt',
        'code',
        'created',
        'emptySince',
        'foundBy',
        'game',
        'kind',
        'phase',
        'played',
        'public',
        'result',
        'seats',
        'settings',
        'trail',
        'turn',
        'v',
        'waitSince',
      ].sort(),
    );
    expect(Object.keys(seatOf(s, 1)!).sort()).toEqual(
      ['awaySince', 'left', 'look', 'pairs', 'present', 'ready', 'tab'].sort(),
    );
    expect(JSON.stringify(s)).not.toMatch(/name|nick|account|ip"|addr/i);
    expect(isRoomState(structuredClone(s))).toBe(true);
  });

  it('a protocol 4 room (2-tuples, no v), a protocol 5 or a protocol 6 room is not a v7 room', () => {
    const v4 = {
      code: '1234',
      size: 6,
      set: 'classic',
      public: false,
      created: T0,
      phase: 'playing',
      tabs: [A, B],
      game: null,
      turn: 1,
      scores: [0, 0],
      closeAt: null,
      again: [false, false],
      present: [true, true],
      awaySince: [null, null],
      left: [false, false],
      emptySince: null,
    };
    expect(isRoomState(v4)).toBe(false);
    expect(isRoomState(null)).toBe(false);
    expect(isRoomState({ ...started(2), seats: [null, null] })).toBe(false);
    // protocol 5: v 5, no kind, no trail
    const { kind: _k, trail: _t, ...v5 } = { ...started(2), v: 5 };
    expect(isRoomState(v5)).toBe(false);
    expect(isRoomState({ ...started(2), v: 5 })).toBe(false);
    expect(isRoomState({ ...started(2), kind: 'trail' })).toBe(false); // no trail data
    // protocol 6 (SCRUM-456): v 6, Pexeso size/set at the top, Trail level in `trail`
    const { settings: _s, ...rest } = started(2);
    const v6 = { ...rest, v: 6, size: 6, set: 'classic' };
    expect(isRoomState(v6)).toBe(false);
    expect(isRoomState({ ...v6, v: 7 })).toBe(false); // no settings
    expect(isRoomState({ ...started(2), v: 6 })).toBe(false);
    // settings that do not fit the room's game, or junk settings
    expect(isRoomState({ ...started(2), settings: { level: 9 } })).toBe(false);
    expect(isRoomState({ ...started(2), settings: { size: 7, set: 'classic' } })).toBe(false);
    expect(isRoomState({ ...started(2), settings: { size: 6, set: 'classic', x: 1 } })).toBe(false);
    expect(isRoomState(structuredClone(started(2)))).toBe(true);
    expect(ROOMS_PROTOCOL_VERSION).toBe(7);
  });

  it('a look that is out of range is never stored (guest)', () => {
    const s = createRoom('1234', PX6, A, T0, false, { ...LOOK, fur: 99 });
    expect(seatOf(s, 1)!.look).toBeNull();
  });
});
