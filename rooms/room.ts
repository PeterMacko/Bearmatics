// SCRUM-368 / SCRUM-437: the Pexeso room for 2-4 players as pure functions (no Cloudflare APIs,
// time and random source passed in), so every rule is unit-tested; `index.ts` only stores the
// state, keeps the sockets and sends what these functions return. The board rules come from the
// single-player engine (`src/logic/pexeso.ts`); this file adds seats, the waiting room + Start,
// turns, pairs, presence, Play again and expiry.
//
// Rules (protocol 5, the server is the truth; the app only renders):
// - Seats by join order: a join takes the LOWEST free seat; seat 1 = creator. A join is only
//   possible in the waiting room with a free seat; a rejoin with the same tab id gets its own
//   seat back in every phase.
// - `waiting`: nobody flips. Seat 1 starts with >= 2 seats that are ready AND here: seats that
//   are not ready are freed, the board is dealt, seat 1 begins.
// - Waiting room: a non-creator's leave (or away ROOM_AWAY_MS) frees his seat; the creator's
//   leave cancels the room for everyone (`cancelled`). The creator only disconnecting = away.
// - `playing`: turns in seat order, skipping away and left seats. A player on turn who goes away
//   or leaves passes the turn at once (one open card closes now; a shown miss closes first).
//   Away ROOM_AWAY_MS = left; a left seat keeps its marks and never gets turns. Fewer than 2
//   seats not left = `closed`.
// - `ended`: Play again sets the seat ready; the creator's Play again opens the next waiting room
//   (same seats, left seats freed). The creator leaving (leave or away ROOM_AWAY_MS) while ended
//   or in a waiting room cancels the room. A game that ends while the creator has left: nobody
//   can open the next waiting room, so the room is cancelled ROOM_CREATOR_GONE_MS after the end.
// - A seat that has left cannot leave again (a left creator back to watch cancels nothing).
import { pickLook, validLook, type BearLook } from '../shared/bearLook';
import {
  closeMiss,
  isFinished,
  isPexesoSet,
  newGame,
  tapCard,
  type PexesoGame,
  type PexesoSet,
} from '../src/logic/pexeso';
import {
  ROOM_ABANDONED_MS,
  ROOM_AWAY_MS,
  ROOM_CLOSE_MS,
  ROOM_CREATOR_GONE_MS,
  ROOM_EMPTY_MS,
  ROOM_MAX_AGE_MS,
  ROOM_SEATS,
  ROOM_WAIT_MS,
  SEATS,
  isRoomSize,
  type CardView,
  type RoomEvent,
  type RoomPhase,
  type RoomSize,
  type PexesoSnapshot,
  type Seat,
  type SeatView,
} from '../shared/roomsProtocol';

/** Shape version of the stored state (a room stored by protocol 4 has none: deleted on wake). */
export const ROOM_STATE_VERSION = 5;

/** One taken seat, as stored (the tab id never leaves the server). */
export type SeatState = Readonly<{
  /** Random per-tab id (sessionStorage); a reconnect with it gets this seat back. */
  tab: string;
  /** Bear parts from the first create/join of this seat; null = guest. Kept for the room's life. */
  look: BearLook | null;
  /** A socket is open now. */
  present: boolean;
  /** Since when disconnected without leaving (null = connected, or left). */
  awaySince: number | null;
  /** Sent `leave`, or was away ROOM_AWAY_MS during a game (never gets turns again). */
  left: boolean;
  /** Pairs found in this game. */
  pairs: number;
  /** In the room for the next Start (see SeatView.ready). */
  ready: boolean;
}>;

/**
 * Everything a room keeps in Durable Object storage (key `s`): size, card set, public flag,
 * phase, 4 seat slots (tab id, bear look, presence, pairs, ready), board, turn, times. Deleted
 * with the room. No names, accounts or addresses.
 */
export type RoomState = Readonly<{
  v: typeof ROOM_STATE_VERSION;
  code: string;
  size: RoomSize;
  set: PexesoSet;
  public: boolean;
  created: number;
  /** When the current waiting room opened (creation, or the creator's Play again). */
  waitSince: number;
  /** Games started in this room (0 = still the first waiting room). */
  played: number;
  phase: RoomPhase;
  /** Seat 1..4 at index 0..3; null = free. */
  seats: readonly (SeatState | null)[];
  game: PexesoGame | null;
  /** Per card, the seat that found its pair (null: not found). */
  foundBy: readonly (Seat | null)[];
  turn: Seat;
  /** When the shown miss closes (and the turn passes). */
  closeAt: number | null;
  /** The last finished game (kept through the next waiting room until Start). */
  result: PexesoSnapshot['result'];
  /** Since when nobody is connected. */
  emptySince: number | null;
  /**
   * Review #4: the game ended with the creator (seat 1) left: the room is cancelled at this time
   * (ROOM_CREATOR_GONE_MS after the end). Absent = no such deadline.
   */
  endBy?: number;
  /**
   * SCRUM-437 review #1: this waiting room (reopened by the creator's Play again) is not in the
   * public list because the 30 public games were full; it waits like a private one.
   */
  offList?: boolean;
}>;

/** null state = delete the room (storage.deleteAll) and close its sockets with `gone`. */
export type Step = Readonly<{
  state: RoomState | null;
  /** Something visible changed: send a snapshot to every connected seat. */
  changed: boolean;
  ev?: RoomEvent;
  /** Why a deleted room is gone (what its sockets are told); default `expired`. */
  gone?: 'expired' | 'cancelled';
}>;

const same = (state: RoomState | null): Step => ({ state, changed: false });
const idx = (s: Seat) => s - 1;
export const seatOf = (state: RoomState, s: Seat): SeatState | null => state.seats[idx(s)] ?? null;
const withSeat = (state: RoomState, s: Seat, v: SeatState | null): RoomState => ({
  ...state,
  seats: state.seats.map((x, i) => (i === idx(s) ? v : x)),
});
const patchSeat = (state: RoomState, s: Seat, p: Partial<SeatState>): RoomState => {
  const cur = seatOf(state, s);
  return cur ? withSeat(state, s, { ...cur, ...p }) : state;
};
const taken = (state: RoomState): Seat[] => SEATS.filter((s) => seatOf(state, s) !== null);
/** A seat that plays: taken, connected, not left. */
const active = (state: RoomState, s: Seat): boolean => {
  const x = seatOf(state, s);
  return !!x && x.present && !x.left;
};
const notLeft = (state: RoomState): Seat[] => taken(state).filter((s) => !seatOf(state, s)!.left);
const anyPresent = (state: RoomState) => state.seats.some((x) => x?.present === true);
const withEmpty = (state: RoomState, now: number): RoomState => ({
  ...state,
  emptySince: anyPresent(state) ? null : (state.emptySince ?? now),
});

/** The room's card set (always valid in v5 state; Classic for safety). */
export const roomSet = (state: RoomState): PexesoSet =>
  isPexesoSet(state.set) ? state.set : 'classic';

/** Seats taken now (1-4): the lobby row's `players`. */
export const seatsTaken = (state: RoomState): number => taken(state).length;

/** Is `x` a room stored by this protocol (else: a protocol 4 room from before the deploy)? */
export function isRoomState(x: unknown): x is RoomState {
  if (typeof x !== 'object' || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    o.v === ROOM_STATE_VERSION &&
    typeof o.code === 'string' &&
    isRoomSize(o.size) &&
    Array.isArray(o.seats) &&
    o.seats.length === ROOM_SEATS
  );
}

const newSeat = (tab: string, look: BearLook | null): SeatState => ({
  tab,
  look: look && validLook(look) ? pickLook(look) : null,
  present: false,
  awaySince: null,
  left: false,
  pairs: 0,
  ready: true,
});

export function createRoom(
  code: string,
  size: RoomSize,
  set: PexesoSet,
  tab: string,
  now: number,
  isPublic = false,
  look: BearLook | null = null,
): RoomState {
  return {
    v: ROOM_STATE_VERSION,
    code,
    size,
    set,
    public: isPublic,
    created: now,
    waitSince: now,
    played: 0,
    phase: 'waiting',
    seats: [newSeat(tab, look), null, null, null],
    game: null,
    foundBy: [],
    turn: 1,
    closeAt: null,
    result: null,
    emptySince: now,
  };
}

/**
 * The creator's socket was never open (no connect, no disconnect yet). A creator whose socket
 * closed later (phone locked, app in the background) has `awaySince` set and is not this.
 */
const creatorNeverConnected = (state: RoomState): boolean => {
  const c = seatOf(state, 1);
  return (
    state.phase === 'waiting' && state.played === 0 && !!c && !c.present && c.awaySince === null
  );
};

/**
 * Deleted rooms answer no-game; waiting, ended-by-time rooms are gone as soon as they are due.
 * A waiting room keeps its code the full ROOM_WAIT_MS (from creation, or from the creator's Play
 * again) even when the creator's phone sleeps; only a room whose creator never connected goes
 * after ROOM_ABANDONED_MS.
 */
export function isExpired(state: RoomState, now: number): boolean {
  if (now >= state.created + ROOM_MAX_AGE_MS) return true;
  if (state.phase === 'waiting' && now >= state.waitSince + ROOM_WAIT_MS) return true;
  if (creatorNeverConnected(state) && now >= state.created + ROOM_ABANDONED_MS) return true;
  return state.emptySince !== null && now >= state.emptySince + ROOM_EMPTY_MS;
}

export type Admission =
  Readonly<{ kind: 'seat'; seat: Seat }> | Readonly<{ kind: 'no-game' | 'expired' | 'full' }>;

/**
 * Who may connect with `tab`: own seat back (every phase), else the LOWEST free seat while the
 * room waits, else full (also every join after Start).
 */
export function admit(state: RoomState | null, tab: string, now: number): Admission {
  if (!state) return { kind: 'no-game' };
  if (isExpired(state, now)) return { kind: 'expired' };
  const own = SEATS.find((s) => seatOf(state, s)?.tab === tab);
  if (own) return { kind: 'seat', seat: own };
  if (state.phase === 'waiting') {
    const free = SEATS.find((s) => seatOf(state, s) === null);
    if (free) return { kind: 'seat', seat: free };
  }
  return { kind: 'full' };
}

/**
 * The next seat in seat order after `from` that plays (here, not left); `from` itself when no
 * other seat plays (the turn stays: nobody to pass it to).
 */
export function nextTurn(state: RoomState, from: Seat): Seat {
  for (let k = 1; k < ROOM_SEATS; k++) {
    const s = (((from - 1 + k) % ROOM_SEATS) + 1) as Seat;
    if (active(state, s)) return s;
  }
  return from;
}

/**
 * The seat on turn stopped playing (away or left): pass the turn now. One open card closes now;
 * a shown miss (2 open, closing) closes first by its timer, which then passes the turn (tick).
 */
function passIfGone(state: RoomState): RoomState {
  const g = state.game;
  if (state.phase !== 'playing' || !g || active(state, state.turn)) return state;
  if (g.closing) return state; // tick closes the miss and passes the turn
  const turn = nextTurn(state, state.turn);
  if (turn === state.turn) return state; // nobody to pass it to: the turn (and the card) stay
  return { ...state, game: g.open.length ? { ...g, open: [] } : g, turn };
}

/** Fewer than 2 seats not left during a game: over for good. */
function closeIfAlone(state: RoomState): RoomState {
  if (state.phase !== 'playing' || notLeft(state).length >= 2) return state;
  return { ...state, phase: 'closed', closeAt: null };
}

/**
 * A socket for `seat` is open: a fresh join (takes the seat, `joined`), a reconnect or a reload.
 * A rejoin keeps the seat's first look (`look` is used only for a fresh seat).
 */
export function connect(
  state: RoomState,
  seat: Seat,
  tab: string,
  look: BearLook | null = null,
): Step {
  const cur = seatOf(state, seat);
  if (!cur) {
    const s = withSeat({ ...state, emptySince: null }, seat, {
      ...newSeat(tab, look),
      present: true,
    });
    return { state: s, changed: true, ev: { k: 'joined', seat } };
  }
  const wasAway = !cur.present && cur.awaySince !== null && !cur.left;
  let s = patchSeat({ ...state, emptySince: null }, seat, {
    present: true,
    awaySince: null,
  });
  // `back` returns the seat to the rotation: a turn nobody can play (all were away) is his.
  if (s.phase === 'playing' && !cur.left && !active(s, s.turn) && !s.game?.closing) {
    const g = s.game!;
    s = { ...s, turn: seat, game: g.open.length ? { ...g, open: [] } : g };
  }
  const ev: RoomEvent | undefined =
    wasAway && state.phase !== 'closed' ? { k: 'back', seat } : undefined;
  return ev ? { state: s, changed: true, ev } : { state: s, changed: true };
}

/** The socket of `seat` closed without `leave` (network, tab closed, phone asleep). */
export function disconnect(state: RoomState, seat: Seat, now: number): Step {
  const cur = seatOf(state, seat);
  if (!cur || !cur.present) return same(state);
  let s = patchSeat(state, seat, { present: false, awaySince: cur.left ? null : now });
  s = passIfGone(withEmpty(s, now));
  if (cur.left || s.phase === 'closed') return { state: s, changed: true };
  return { state: s, changed: true, ev: { k: 'away', seat } };
}

/** A free seat in the waiting room: gone from `seats` and from the shown result. */
function freeSeat(state: RoomState, seat: Seat): RoomState {
  const s = withSeat(state, seat, null);
  return s.result ? { ...s, result: { pairs: s.result.pairs.filter((p) => p.seat !== seat) } } : s;
}

/** Seat `seat` is gone for good (leave, or away ROOM_AWAY_MS). */
function goneForGood(state: RoomState, seat: Seat, now: number): Step {
  const cur = seatOf(state, seat);
  // Review #3: a seat that already left (e.g. a creator who left mid-game and came back to
  // watch) cannot leave again: no cancel, no change.
  if (!cur || cur.left) return same(state);
  // The creator gone from a waiting room or after a game: cancelled for everyone.
  if (seat === 1 && (state.phase === 'waiting' || state.phase === 'ended')) {
    return { state: null, changed: true, gone: 'cancelled' };
  }
  if (state.phase === 'waiting') {
    return {
      state: withEmpty(freeSeat(state, seat), now),
      changed: true,
      ev: { k: 'left', seat },
    };
  }
  let s = patchSeat(state, seat, { left: true, present: false, awaySince: null, ready: false });
  s = closeIfAlone(passIfGone(withEmpty(s, now)));
  if (state.phase === 'closed') return { state: s, changed: true };
  return { state: s, changed: true, ev: { k: 'left', seat } };
}

/** `leave` from `seat` (Back / Leave in the app). */
export function leave(state: RoomState, seat: Seat, now: number): Step {
  const cur = seatOf(state, seat);
  // A left seat that came back to watch: nothing changes (its socket's close marks it gone).
  if (!cur || cur.left) return same(state);
  return goneForGood(patchSeat(state, seat, { present: false }), seat, now);
}

/**
 * `start` from `seat`: only seat 1 in the waiting room with >= 2 seats ready AND here. Seats not
 * ready (did not press Play again) are freed; a fresh board; pairs 0; seat 1 begins; the last
 * result is gone. Anything else is ignored (no change).
 */
export function start(state: RoomState, seat: Seat, rng: () => number): Step {
  if (state.phase !== 'waiting' || seat !== 1) return same(state);
  const ready = taken(state).filter((s) => {
    const x = seatOf(state, s)!;
    return x.ready && x.present;
  });
  if (ready.length < 2 || !ready.includes(1)) return same(state);
  let s = state;
  for (const t of taken(state)) if (!seatOf(state, t)!.ready) s = withSeat(s, t, null);
  s = {
    ...s,
    seats: s.seats.map((x) => (x ? { ...x, pairs: 0 } : x)),
    phase: 'playing',
    played: state.played + 1,
    game: newGame(state.size, rng, roomSet(state)),
    foundBy: Array.from({ length: state.size * 2 }, () => null),
    turn: 1,
    closeAt: null,
    result: null,
  };
  return { state: s, changed: true, ev: { k: 'start' } };
}

/**
 * A tap on card `i` by `seat`. Ignored (no change) unless the game is running, it is that
 * seat's turn, no miss is waiting to close, and the card is face down.
 */
export function flip(state: RoomState, seat: Seat, i: number, now: number): Step {
  const g = state.game;
  if (state.phase !== 'playing' || !g || state.turn !== seat || g.closing) return same(state);
  if (!active(state, seat)) return same(state);
  if (!Number.isInteger(i) || i < 0 || i >= g.cards.length) return same(state);
  if (g.found[i] || g.open.includes(i)) return same(state);
  const next = tapCard(g, i);
  if (next.foundPairs > g.foundPairs) {
    const foundBy = g.cards.map((_, k) =>
      next.found[k] && !g.found[k] ? seat : (state.foundBy[k] ?? null),
    );
    const me = seatOf(state, seat)!;
    let s = patchSeat({ ...state, game: next, foundBy }, seat, { pairs: me.pairs + 1 });
    if (isFinished(next)) {
      // The result lists every seat that played it to the end (not the ones who left).
      const pairs = notLeft(s).map((t) => ({ seat: t, pairs: seatOf(s, t)!.pairs }));
      s = {
        ...s,
        phase: 'ended',
        result: { pairs },
        seats: s.seats.map((x) => (x ? { ...x, ready: false } : x)),
      };
      // Review #4: the creator has left: nobody can open the next waiting room; the room
      // closes ROOM_CREATOR_GONE_MS after the end (the others keep their end screen meanwhile).
      if (seatOf(s, 1)?.left) s = { ...s, endBy: now + ROOM_CREATOR_GONE_MS };
      return { state: s, changed: true, ev: { k: 'end' } };
    }
    // Pair: the player keeps the turn.
    return { state: s, changed: true, ev: { k: 'pair', seat } };
  }
  if (next.closing) {
    return {
      state: { ...state, game: next, closeAt: now + ROOM_CLOSE_MS },
      changed: true,
      ev: { k: 'miss', seat },
    };
  }
  return { state: { ...state, game: next }, changed: true, ev: { k: 'flip', i, seat } };
}

/**
 * Play again from `seat` (after a game): the seat is ready for the next Start. The creator's
 * Play again opens the next waiting room: same seats (the ones who have not pressed stay with
 * ready false and may still press it there), left seats freed, pairs 0, the result kept until
 * Start, a new ROOM_WAIT_MS. Repeated = no change. Review #4: after a game that ended with the
 * creator left nobody can open a waiting room, so every Play again there is no change (no
 * write, no broadcast); the room closes at `endBy`.
 */
export function playAgain(state: RoomState, seat: Seat, now: number): Step {
  const cur = seatOf(state, seat);
  if (!cur || cur.left || cur.ready) return same(state);
  if (state.phase !== 'ended' && state.phase !== 'waiting') return same(state);
  if (state.phase === 'ended' && seatOf(state, 1)?.left) return same(state);
  let s = patchSeat(state, seat, { ready: true });
  if (state.phase === 'ended' && seat === 1) {
    for (const t of taken(s)) if (seatOf(s, t)!.left) s = freeSeat(s, t);
    s = withEmpty(
      {
        ...s,
        phase: 'waiting',
        waitSince: now,
        seats: s.seats.map((x) => (x ? { ...x, pairs: 0 } : x)),
        game: null,
        foundBy: [],
        turn: 1,
        closeAt: null,
      },
      now,
    );
  }
  return { state: s, changed: true, ev: { k: 'again', seat } };
}

/** The next time `tick` has something to do (miss closes, away too long, deletion). */
export function nextDeadline(state: RoomState): number {
  const times = [state.created + ROOM_MAX_AGE_MS];
  if (state.phase === 'waiting') times.push(state.waitSince + ROOM_WAIT_MS);
  if (creatorNeverConnected(state)) times.push(state.created + ROOM_ABANDONED_MS);
  if (state.closeAt !== null) times.push(state.closeAt);
  if (state.emptySince !== null) times.push(state.emptySince + ROOM_EMPTY_MS);
  if (state.endBy !== undefined) times.push(state.endBy);
  if (state.phase !== 'closed') {
    for (const x of state.seats) {
      if (x && x.awaySince !== null) times.push(x.awaySince + ROOM_AWAY_MS);
    }
  }
  return Math.min(...times);
}

/** Apply everything that is due at `now` (alarm). */
export function tick(state: RoomState, now: number): Step {
  // Review #4: the end screen of a game whose creator had left is over: closed for everyone
  // (`cancelled`; the app keeps the ranking).
  if (state.endBy !== undefined && now >= state.endBy) {
    return { state: null, changed: true, gone: 'cancelled' };
  }
  if (isExpired(state, now)) return { state: null, changed: true, gone: 'expired' };
  let s = state;
  let ev: RoomEvent | undefined;
  if (s.closeAt !== null && now >= s.closeAt && s.game) {
    // The miss closes and the turn passes to the next seat that plays.
    s = { ...s, game: closeMiss(s.game), closeAt: null };
    s = { ...s, turn: nextTurn(s, s.turn) };
    ev = { k: 'turn', seat: s.turn };
  }
  if (s.phase !== 'closed') {
    for (const seat of SEATS) {
      const away = seatOf(s, seat)?.awaySince;
      if (away != null && now >= away + ROOM_AWAY_MS) {
        // Away for 10 min counts as leaving.
        const step = goneForGood(s, seat, now);
        if (step.state === null) return step;
        s = step.state;
        ev = step.ev ?? ev;
      }
    }
  }
  return s === state ? same(state) : { state: s, changed: true, ...(ev ? { ev } : {}) };
}

/** Seats with an open socket, as the Durable Object sees them (fixes flags after a restart). */
export function reconcile(state: RoomState, connected: ReadonlySet<Seat>, now: number): RoomState {
  let s = state;
  for (const seat of SEATS) {
    if (seatOf(s, seat)?.present && !connected.has(seat)) s = disconnect(s, seat, now).state ?? s;
  }
  return s;
}

const presenceOf = (x: SeatState): SeatView['presence'] =>
  x.left ? 'left' : x.present ? 'here' : 'away';

/**
 * What `you` sees: the taken seats (look, presence, pairs, ready; never tab ids), only open and
 * found cards carry their picture (hidden faces never leave the server). Exact keys (AC9).
 */
export function snapshot(state: RoomState, you: Seat): PexesoSnapshot {
  const g = state.game;
  const board: CardView[] = g
    ? g.cards.map((p, i) =>
        g.found[i]
          ? { p, found: true, by: state.foundBy[i] ?? null }
          : g.open.includes(i)
            ? { p, found: false }
            : null,
      )
    : [];
  const seats: SeatView[] = [];
  for (const seat of SEATS) {
    const x = seatOf(state, seat);
    if (!x) continue;
    seats.push({
      seat,
      look: x.look ? pickLook(x.look) : null,
      presence: presenceOf(x),
      pairs: x.pairs,
      ready: x.ready,
      race: null,
    });
  }
  return {
    code: state.code,
    phase: state.phase,
    you,
    seats,
    game: 'pexeso',
    size: state.size,
    set: roomSet(state),
    board,
    open: g ? [...g.open] : [],
    closing: g?.closing ?? false,
    turn: state.turn,
    result: state.result
      ? { pairs: state.result.pairs.map((p) => ({ seat: p.seat, pairs: p.pairs })) }
      : null,
  };
}
