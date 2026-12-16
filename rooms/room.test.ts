// SCRUM-368: the 2-player room rules (pure), with fake time and a seeded board.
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
  leave,
  nextDeadline,
  playAgain,
  reconcile,
  snapshot,
  tick,
  winner,
  type RoomState,
  type Step,
} from './room';

const T0 = 1_800_000_000_000;
const A = 'tabaaaaaaaaaaaa1';
const B = 'tabbbbbbbbbbbbb2';
const C = 'tabccccccccccccc3';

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

/** A started game: seat 1 created (size, card set), seat 2 joined; both connected. */
function started(size: 6 | 10 | 15 = 6, seed = 1, set: PexesoSet = 'classic'): RoomState {
  let s = createRoom('1234', size, set, A, T0);
  s = must(connect(s, 1, A, T0, seeded(seed)));
  s = must(connect(s, 2, B, T0 + 1000, seeded(seed)));
  return s;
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

/** A finished 6-picture game: seat 1 takes `seat1Pairs` pairs, misses, seat 2 takes the rest. */
function finish(seed: number, seat1Pairs: number, set: PexesoSet = 'classic'): RoomState {
  let s = started(6, seed, set);
  const pairs = pairsOf(s);
  for (const [a, b] of pairs.slice(0, seat1Pairs))
    s = must(flip(must(flip(s, 1, a, T0)), 1, b, T0));
  s = miss(s, 1, T0);
  for (const [a, b] of pairs.slice(seat1Pairs)) s = must(flip(must(flip(s, 2, a, T0)), 2, b, T0));
  return s;
}

describe('room: create and join', () => {
  it('starts waiting with seat 1 only; no board until seat 2 joins', () => {
    const s = must(connect(createRoom('0042', 10, 'classic', A, T0), 1, A, T0, seeded()));
    expect(s.phase).toBe('waiting');
    expect(s.game).toBeNull();
    const view = snapshot(s, 1);
    expect(view).toMatchObject({
      code: '0042',
      size: 10,
      phase: 'waiting',
      you: 1,
      friend: 'none',
    });
    expect(view.board).toEqual([]);
  });

  it('shuffles the board when seat 2 joins; seat 1 goes first', () => {
    for (const size of [6, 10, 15] as const) {
      const s = started(size);
      expect(s.phase).toBe('playing');
      expect(s.game!.cards).toHaveLength(size * 2);
      expect(s.turn).toBe(1);
      expect(s.tabs).toEqual([A, B]);
      expect(snapshot(s, 2)).toMatchObject({ you: 2, friend: 'here', turn: 1, scores: [0, 0] });
    }
  });

  it('admits: own seat back (reload), seat 2 while waiting, otherwise full / no-game', () => {
    const waiting = createRoom('1234', 6, 'classic', A, T0);
    expect(admit(null, A, T0)).toEqual({ kind: 'no-game' });
    expect(admit(waiting, A, T0)).toEqual({ kind: 'seat', seat: 1 });
    expect(admit(waiting, B, T0)).toEqual({ kind: 'seat', seat: 2 });
    const s = started();
    expect(admit(s, A, T0)).toEqual({ kind: 'seat', seat: 1 });
    expect(admit(s, B, T0)).toEqual({ kind: 'seat', seat: 2 });
    expect(admit(s, C, T0)).toEqual({ kind: 'full' });
  });

  it('a code is joinable for 10 minutes only (creator connected)', () => {
    const waiting = must(connect(createRoom('1234', 6, 'classic', A, T0), 1, A, T0, seeded()));
    expect(admit(waiting, B, T0 + ROOM_WAIT_MS - 1)).toEqual({ kind: 'seat', seat: 2 });
    expect(admit(waiting, B, T0 + ROOM_WAIT_MS)).toEqual({ kind: 'expired' });
    expect(nextDeadline(waiting)).toBe(T0 + ROOM_WAIT_MS);
    expect(tick(waiting, T0 + ROOM_WAIT_MS).state).toBeNull();
  });

  it('SCRUM-371: a creator who never connected loses the code after 60 s', () => {
    expect(ROOM_ABANDONED_MS).toBe(60_000);
    // never connected (the create socket was never opened)
    const never = createRoom('1234', 6, 'classic', A, T0);
    expect(nextDeadline(never)).toBe(T0 + ROOM_ABANDONED_MS);
    expect(admit(never, B, T0 + ROOM_ABANDONED_MS - 1)).toEqual({ kind: 'seat', seat: 2 });
    expect(admit(never, B, T0 + ROOM_ABANDONED_MS)).toEqual({ kind: 'expired' });
    // a started game is not affected (the friend's 10 min away rule applies)
    const playing = must(disconnect(must(disconnect(started(), 1, T0 + 5000)), 2, T0 + 6000));
    expect(isExpired(playing, T0 + 6000 + ROOM_ABANDONED_MS)).toBe(false);
  });

  it("SCRUM-371 re-review #2: the creator's phone sleeps: the code stays the full 10 min", () => {
    const waiting = must(connect(createRoom('1234', 6, 'classic', A, T0), 1, A, T0, seeded()));
    // the phone locks 30 s after the code was shown: its socket closes
    const asleep = must(disconnect(waiting, 1, T0 + 30_000));
    expect(nextDeadline(asleep)).toBe(T0 + ROOM_WAIT_MS);
    expect(isExpired(asleep, T0 + 5 * 60_000)).toBe(false);
    expect(tick(asleep, T0 + 5 * 60_000).state).toBe(asleep);
    // the friend joins after 5 min: the game starts
    expect(admit(asleep, B, T0 + 5 * 60_000)).toEqual({ kind: 'seat', seat: 2 });
    const joined = must(connect(asleep, 2, B, T0 + 5 * 60_000, seeded()));
    expect(joined.phase).toBe('playing');
    // the creator wakes up: same seat
    expect(admit(joined, A, T0 + 6 * 60_000)).toEqual({ kind: 'seat', seat: 1 });
    const back = must(connect(joined, 1, A, T0 + 6 * 60_000, seeded()));
    expect(snapshot(back, 1)).toMatchObject({ you: 1, phase: 'playing', friend: 'here' });
    // nobody joined: the code is gone at 10 min (as before)
    expect(admit(asleep, B, T0 + ROOM_WAIT_MS)).toEqual({ kind: 'expired' });
    expect(tick(asleep, T0 + ROOM_WAIT_MS).state).toBeNull();
  });
});

describe('room: turns (AC3)', () => {
  it('uses the same close delay as single-player Pexeso (1.5 s)', () => {
    expect(ROOM_CLOSE_MS).toBe(PEXESO_CLOSE_MS);
    expect(ROOM_CLOSE_MS).toBe(1500);
  });

  it('a pair: the player keeps it and plays again', () => {
    let s = started();
    const [a, b] = pairsOf(s)[0];
    const first = flip(s, 1, a, T0 + 2000);
    expect(first.ev).toEqual({ k: 'flip', i: a, seat: 1 });
    s = must(first);
    expect(snapshot(s, 2).board[a]).toEqual({ p: s.game!.cards[a], found: false });
    const second = flip(s, 1, b, T0 + 2100);
    expect(second.ev).toEqual({ k: 'pair', seat: 1 });
    s = must(second);
    expect(s.scores).toEqual([1, 0]);
    expect(s.turn).toBe(1);
    expect(snapshot(s, 2).board[b]).toEqual({ p: s.game!.cards[b], found: true, by: 1 });
    expect(snapshot(s, 1).board[a]).toEqual({ p: s.game!.cards[a], found: true, by: 1 });
  });

  it('SCRUM-373: found pairs carry the seat that found them (marks on both screens)', () => {
    let s = miss(started(), 1, T0 + 2000);
    expect(s.turn).toBe(2);
    const [a, b] = pairsOf(s)[0];
    s = must(flip(s, 2, a, T0 + 5000));
    s = must(flip(s, 2, b, T0 + 5100));
    for (const you of [1, 2] as const) {
      expect(snapshot(s, you).board[a]).toEqual({ p: s.game!.cards[a], found: true, by: 2 });
      expect(snapshot(s, you).board[b]).toEqual({ p: s.game!.cards[b], found: true, by: 2 });
    }
    // protocol 2 added `by`; protocol 3 (SCRUM-391) the card set; 4 (SCRUM-429) public games
    expect(ROOMS_PROTOCOL_VERSION).toBe(4);
  });

  it('a miss: both cards stay open 1.5 s, then close and the turn passes', () => {
    let s = started();
    const [a, b] = missOf(s);
    s = must(flip(s, 1, a, T0 + 2000));
    const m = flip(s, 1, b, T0 + 2100);
    expect(m.ev).toEqual({ k: 'miss', seat: 1 });
    s = must(m);
    expect(s.closeAt).toBe(T0 + 2100 + 1500);
    expect(snapshot(s, 1)).toMatchObject({ open: [a, b], closing: true, turn: 1 });
    expect(nextDeadline(s)).toBe(T0 + 3600);
    expect(tick(s, T0 + 3599).changed).toBe(false);
    const closed = tick(s, T0 + 3600);
    expect(closed.ev).toEqual({ k: 'turn', seat: 2 });
    s = must(closed);
    expect(snapshot(s, 2)).toMatchObject({ open: [], closing: false, turn: 2 });
    expect(snapshot(s, 2).board.every((c) => c === null)).toBe(true);
  });

  it('the server ignores taps from the player not on turn', () => {
    const s = started();
    const r = flip(s, 2, 0, T0 + 2000);
    expect(r.changed).toBe(false);
    expect(r.state).toBe(s);
  });

  it('ignores taps during the close delay (even by the player on turn)', () => {
    let s = started();
    const [a, b] = missOf(s);
    s = must(flip(must(flip(s, 1, a, T0)), 1, b, T0));
    const other = s.game!.cards.findIndex((_, i) => i !== a && i !== b);
    expect(flip(s, 1, other, T0 + 100).changed).toBe(false);
    expect(flip(s, 2, other, T0 + 100).changed).toBe(false);
  });

  it('ignores taps on open or found cards and bad indices', () => {
    let s = started();
    const [a, b] = pairsOf(s)[0];
    s = must(flip(s, 1, a, T0));
    expect(flip(s, 1, a, T0).changed).toBe(false); // open
    s = must(flip(s, 1, b, T0));
    expect(flip(s, 1, a, T0).changed).toBe(false); // found
    expect(flip(s, 1, b, T0).changed).toBe(false);
    for (const i of [-1, 12, 1.5, Number.NaN]) expect(flip(s, 1, i, T0).changed).toBe(false);
  });

  it('ignores taps before the game starts and after it ends', () => {
    const waiting = createRoom('1234', 6, 'classic', A, T0);
    expect(flip(waiting, 1, 0, T0).changed).toBe(false);
    let s = started();
    for (const [a, b] of pairsOf(s)) s = must(flip(must(flip(s, 1, a, T0)), 1, b, T0));
    expect(s.phase).toBe('ended');
    expect(flip(s, 1, 0, T0).changed).toBe(false);
  });

  it('never sends hidden card faces to clients', () => {
    let s = started(15);
    const [a, b] = missOf(s);
    s = must(flip(s, 1, a, T0));
    const view = snapshot(s, 2);
    const shown = view.board.filter((c) => c !== null);
    expect(shown).toEqual([{ p: s.game!.cards[a], found: false }]);
    const text = JSON.stringify(view);
    for (const p of new Set(s.game!.cards)) {
      if (p !== s.game!.cards[a]) expect(text).not.toContain(`"${p}"`);
    }
    expect(b).not.toBe(a);
  });
});

describe('room: scores, end, draw, play again', () => {
  it('counts pairs per seat and ends with the winner', () => {
    let s = started();
    const pairs = pairsOf(s);
    // seat 1 takes 4 pairs, misses, seat 2 takes the last 2.
    for (const [a, b] of pairs.slice(0, 4)) s = must(flip(must(flip(s, 1, a, T0)), 1, b, T0));
    s = miss(s, 1, T0);
    expect(s.turn).toBe(2);
    for (const [a, b] of pairs.slice(4)) s = must(flip(must(flip(s, 2, a, T0)), 2, b, T0));
    expect(s.phase).toBe('ended');
    expect(s.scores).toEqual([4, 2]);
    expect(snapshot(s, 2).result).toEqual({ winner: 1 });
  });

  it('a draw is possible (6 and 10 pictures)', () => {
    for (const size of [6, 10] as const) {
      let s = started(size);
      const pairs = pairsOf(s);
      const half = size / 2;
      for (const [a, b] of pairs.slice(0, half)) s = must(flip(must(flip(s, 1, a, T0)), 1, b, T0));
      s = miss(s, 1, T0);
      for (const [a, b] of pairs.slice(half)) s = must(flip(must(flip(s, 2, a, T0)), 2, b, T0));
      expect(s.scores).toEqual([half, half]);
      expect(snapshot(s, 1).result).toEqual({ winner: null });
    }
    expect(winner([7, 8])).toBe(2);
  });

  it('play again needs both; new shuffled board of the same size, scores reset', () => {
    let s = finish(3, 4);
    const oldCards = s.game!.cards;
    const one = playAgain(s, 1, seeded(99));
    expect(one.ev).toEqual({ k: 'again', seat: 1 });
    s = must(one);
    expect(s.phase).toBe('ended');
    expect(snapshot(s, 2).again).toEqual([true, false]);
    expect(playAgain(s, 1, seeded(99)).changed).toBe(false); // pressing twice changes nothing
    const both = playAgain(s, 2, seeded(99));
    expect(both.ev).toEqual({ k: 'new-game' });
    s = must(both);
    expect(s.phase).toBe('playing');
    expect(s.game!.cards).toHaveLength(12);
    expect(s.game!.cards).not.toEqual(oldCards);
    expect(s.scores).toEqual([0, 0]);
    expect(s.again).toEqual([false, false]);
  });

  it('the loser starts the next game', () => {
    let s = finish(3, 4); // seat 1 won 4:2
    s = must(playAgain(must(playAgain(s, 1, seeded(5))), 2, seeded(5)));
    expect(s.turn).toBe(2);
    s = finish(4, 1); // seat 2 won 5:1
    s = must(playAgain(must(playAgain(s, 2, seeded(5))), 1, seeded(5)));
    expect(s.turn).toBe(1);
  });

  it('after a draw seat 2 (the joiner) starts', () => {
    let s = finish(6, 3);
    expect(winner(s.scores)).toBeNull();
    s = must(playAgain(must(playAgain(s, 1, seeded(5))), 2, seeded(5)));
    expect(s.turn).toBe(2);
  });

  it('play again only after the end', () => {
    expect(playAgain(started(), 1, seeded()).changed).toBe(false);
  });
});

describe('SCRUM-391: the card set of the room (protocol 3)', () => {
  /** Each picture of the deal twice, `size` different ones, all from `set`. */
  function expectDealOf(s: RoomState, set: PexesoSet, size: number) {
    const cards = s.game!.cards;
    expect(cards).toHaveLength(size * 2);
    const kinds = new Set(cards);
    expect(kinds.size).toBe(size);
    for (const p of kinds) {
      expect(SET_PICTURES[set]).toContain(p);
      expect(cards.filter((c) => c === p)).toHaveLength(2);
    }
  }

  it('the creator chooses the set; the server deals only its pictures (6, 10, 15), both seats are told the set', () => {
    for (const set of PEXESO_SETS)
      for (const size of [6, 10, 15] as const)
        for (const seed of [1, 7, 42]) {
          const waiting = createRoom('1234', size, set, A, T0);
          expect(waiting.set).toBe(set);
          expect(snapshot(waiting, 1).set).toBe(set);
          const s = started(size, seed, set);
          expect(s.set).toBe(set);
          expectDealOf(s, set, size);
          expect(snapshot(s, 1).set).toBe(set);
          expect(snapshot(s, 2).set).toBe(set);
        }
  });

  it('the two sets share no picture (a deal of one never shows the other)', () => {
    const [one, two] = PEXESO_SETS.map((set) => SET_PICTURES[set]);
    expect(one.filter((p) => two.includes(p))).toEqual([]);
  });

  it('a Classic room deals as before (the same cards as newGame without a set)', () => {
    for (const size of [6, 10, 15] as const)
      expect(started(size, 5).game!.cards).toEqual(newGame(size, seeded(5)).cards);
  });

  it('Play again keeps the set: a new board of the same set and size', () => {
    for (const set of PEXESO_SETS) {
      let s = finish(3, 4, set);
      s = must(playAgain(must(playAgain(s, 1, seeded(11))), 2, seeded(11)));
      expect(s.phase).toBe('playing');
      expect(s.set).toBe(set);
      expectDealOf(s, set, 6);
      expect(snapshot(s, 2).set).toBe(set);
    }
  });

  it('the set survives storage (JSON) and every later step (flip, away, back, tick)', () => {
    const set = PEXESO_SETS[1];
    let s = structuredClone(started(6, 2, set)) as RoomState;
    s = miss(s, 1, T0 + 2000);
    s = must(disconnect(s, 2, T0 + 3000));
    s = must(connect(s, 2, B, T0 + 4000, seeded()));
    expect(s.set).toBe(set);
    expect(snapshot(s, 1).set).toBe(set);
  });

  it('a room stored before protocol 3 (no set) is Classic: snapshots say classic, Play again deals Classic', () => {
    const { set: _omit, ...stored } = finish(3, 4);
    const old = stored as RoomState;
    expect('set' in old).toBe(false);
    expect(snapshot(old, 1).set).toBe('classic');
    expect(snapshot(old, 2).set).toBe('classic');
    const s = must(playAgain(must(playAgain(old, 1, seeded(9))), 2, seeded(9)));
    expectDealOf(s, 'classic', 6);
    expect(snapshot(s, 1).set).toBe('classic');
    // an old waiting room joined after the deploy: a Classic board
    const { set: _w, ...waiting } = createRoom('1234', 10, 'classic', A, T0);
    const joined = must(connect(waiting as RoomState, 2, B, T0 + 1000, seeded(4)));
    expectDealOf(joined, 'classic', 10);
    // a damaged value reads as Classic too
    const damaged = { ...finish(3, 4), set: 'Pokemon' } as unknown as RoomState;
    expect(snapshot(damaged, 1).set).toBe('classic');
  });
});

describe('room: leave, away, back (fake time)', () => {
  it('leave: the other gets friend-left and the game is closed', () => {
    const r = leave(started(), 2, T0 + 5000);
    expect(r.notes).toEqual([{ to: 1, t: 'friend-left' }]);
    const s = must(r);
    expect(s.phase).toBe('closed');
    expect(snapshot(s, 1).friend).toBe('left');
    expect(flip(s, 1, 0, T0).changed).toBe(false);
  });

  it('seat 1 leaving a waiting room deletes it', () => {
    expect(leave(createRoom('1234', 6, 'classic', A, T0), 1, T0).state).toBeNull();
  });

  it('disconnect without leave: friend-away, then friend-back on reconnect with the same seat', () => {
    let s = started();
    const away = disconnect(s, 2, T0 + 5000);
    expect(away.notes).toEqual([{ to: 1, t: 'friend-away' }]);
    s = must(away);
    expect(snapshot(s, 1).friend).toBe('away');
    expect(admit(s, B, T0 + 13_000)).toEqual({ kind: 'seat', seat: 2 });
    const back = connect(s, 2, B, T0 + 13_000, seeded());
    expect(back.notes).toEqual([{ to: 1, t: 'friend-back' }]);
    s = must(back);
    expect(snapshot(s, 1).friend).toBe('here');
    expect(s.game!.cards).toEqual(started().game!.cards); // board kept, not re-dealt
  });

  it('away for 10 min counts as leaving', () => {
    let s = must(disconnect(started(), 2, T0 + 5000));
    expect(nextDeadline(s)).toBe(T0 + 5000 + ROOM_AWAY_MS);
    expect(tick(s, T0 + 5000 + ROOM_AWAY_MS - 1).changed).toBe(false);
    const r = tick(s, T0 + 5000 + ROOM_AWAY_MS);
    expect(r.notes).toEqual([{ to: 1, t: 'friend-left' }]);
    s = must(r);
    expect(s.phase).toBe('closed');
    expect(snapshot(s, 1).friend).toBe('left');
  });

  it('a disconnect while the other is already away sends nothing; a reconnect of the replaced socket is not away', () => {
    let s = must(disconnect(started(), 2, T0));
    const r = disconnect(s, 1, T0 + 1);
    expect(r.notes).toEqual([]);
    s = must(r);
    expect(s.emptySince).toBe(T0 + 1);
    expect(disconnect(s, 1, T0 + 2).changed).toBe(false);
  });

  it('reconcile marks seats without a socket as away (after a restart)', () => {
    const s = reconcile(started(), new Set<Seat>([1]), T0 + 10);
    expect(s.present).toEqual([true, false]);
    expect(s.awaySince).toEqual([null, T0 + 10]);
  });
});

describe('room: expiry and privacy (AC8)', () => {
  it('is deleted 10 min after both players left or disconnected', () => {
    let s = must(disconnect(must(disconnect(started(), 1, T0 + 5000)), 2, T0 + 6000));
    expect(isExpired(s, T0 + 6000 + ROOM_EMPTY_MS - 1)).toBe(false);
    expect(nextDeadline(s)).toBeLessThanOrEqual(T0 + 6000 + ROOM_EMPTY_MS);
    // the away timers fire first (friend-left), the deletion follows
    s = must(tick(s, T0 + 5000 + ROOM_AWAY_MS));
    expect(tick(s, T0 + 6000 + ROOM_EMPTY_MS).state).toBeNull();
    let l = must(leave(started(), 1, T0 + 100));
    l = must(disconnect(l, 2, T0 + 200));
    expect(tick(l, T0 + 200 + ROOM_EMPTY_MS).state).toBeNull();
  });

  it('is deleted at most 2 h after it was created, even while playing', () => {
    const s = started();
    expect(nextDeadline(s)).toBe(T0 + ROOM_MAX_AGE_MS);
    expect(isExpired(s, T0 + ROOM_MAX_AGE_MS)).toBe(true);
    expect(tick(s, T0 + ROOM_MAX_AGE_MS).state).toBeNull();
    expect(admit(s, A, T0 + ROOM_MAX_AGE_MS)).toEqual({ kind: 'expired' });
  });

  it('stores only board, card set, public flag, turn, scores, phase, times and the two tab ids', () => {
    const s = started();
    expect(Object.keys(s).sort()).toEqual(
      [
        'again',
        'awaySince',
        'closeAt',
        'code',
        'created',
        'emptySince',
        'foundBy',
        'game',
        'left',
        'phase',
        'present',
        'public',
        'scores',
        'set',
        'size',
        'tabs',
        'turn',
      ].sort(),
    );
    const text = JSON.stringify(s);
    expect(text).not.toMatch(/name|nick|account|ip|addr/i);
  });

  it('never puts the tab ids into snapshots', () => {
    const text = JSON.stringify([snapshot(started(), 1), snapshot(started(), 2)]);
    expect(text).not.toContain(A);
    expect(text).not.toContain(B);
  });
});
