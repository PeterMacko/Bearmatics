// SCRUM-368: the 2-player Pexeso room as pure functions (no Cloudflare APIs, time and random
// source passed in), so every rule is unit-tested; `index.ts` only stores the state, keeps the
// sockets and sends what these functions return. The board rules come from the single-player
// engine (`src/logic/pexeso.ts`); this file adds seats, turns, scores, presence and expiry.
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
  ROOM_EMPTY_MS,
  ROOM_MAX_AGE_MS,
  ROOM_WAIT_MS,
  type CardView,
  type RoomEvent,
  type RoomPhase,
  type RoomSize,
  type RoomSnapshot,
  type Seat,
} from '../shared/roomsProtocol';

/**
 * Everything a room keeps in Durable Object storage: board, card set, public flag, turn, scores,
 * phase, 2 tab ids, times.
 */
export type RoomState = Readonly<{
  code: string;
  size: RoomSize;
  /**
   * SCRUM-391 (protocol 3): the creator's card set; every deal (also Play again) uses it.
   * Missing in rooms stored before protocol 3: those are Classic (`roomSet`).
   */
  set?: PexesoSet;
  /** SCRUM-429 (protocol 4): listed in the public games list while it waits. Missing = private. */
  public?: boolean;
  created: number;
  phase: RoomPhase;
  /** Random per-tab ids of seat 1 and seat 2 (null until seat 2 joins). */
  tabs: readonly [string, string | null];
  game: PexesoGame | null;
  /** SCRUM-373: per card, the seat that found its pair (null: not found). Missing in rooms stored before. */
  foundBy?: readonly (Seat | null)[];
  turn: Seat;
  scores: readonly [number, number];
  /** When the shown miss closes (and the turn passes). */
  closeAt: number | null;
  again: readonly [boolean, boolean];
  /** Connected now (a socket is open). */
  present: readonly [boolean, boolean];
  /** Since when a seat is disconnected without leaving (null = connected or never joined). */
  awaySince: readonly [number | null, number | null];
  /** Sent `leave`. */
  left: readonly [boolean, boolean];
  /** Since when nobody is connected. */
  emptySince: number | null;
}>;

/** A message just for one seat besides the snapshots. */
export type Note = Readonly<{ to: Seat; t: 'friend-away' | 'friend-back' | 'friend-left' }>;

/** null state = delete the room (storage.deleteAll) and close its sockets. */
export type Step = Readonly<{
  state: RoomState | null;
  /** Something changed: send a snapshot to every connected seat. */
  changed: boolean;
  ev?: RoomEvent;
  notes: readonly Note[];
}>;

const other = (s: Seat): Seat => (s === 1 ? 2 : 1);
const at = <T>(pair: readonly [T, T], s: Seat): T => pair[s - 1];
const put = <T>(pair: readonly [T, T], s: Seat, v: T): readonly [T, T] =>
  s === 1 ? [v, pair[1]] : [pair[0], v];
const same = (state: RoomState | null): Step => ({ state, changed: false, notes: [] });

/** The room's card set; a room stored before protocol 3 (no `set`) is Classic. */
export const roomSet = (state: RoomState): PexesoSet =>
  isPexesoSet(state.set) ? state.set : 'classic';

export function createRoom(
  code: string,
  size: RoomSize,
  set: PexesoSet,
  tab: string,
  now: number,
  isPublic = false,
): RoomState {
  return {
    code,
    size,
    set,
    public: isPublic,
    created: now,
    phase: 'waiting',
    tabs: [tab, null],
    game: null,
    foundBy: [],
    turn: 1,
    scores: [0, 0],
    closeAt: null,
    again: [false, false],
    present: [false, false],
    awaySince: [null, null],
    left: [false, false],
    emptySince: now,
  };
}

/**
 * The creator's socket was never open (no connect, no disconnect yet). A creator whose socket
 * closed later (phone locked, app in the background) has `awaySince` set and is not this.
 */
const creatorNeverConnected = (state: RoomState): boolean =>
  state.phase === 'waiting' && !state.present[0] && state.awaySince[0] === null;

/**
 * Deleted rooms answer no-game; waiting, ended-by-time rooms are gone as soon as they are due.
 * A waiting room keeps its code the full ROOM_WAIT_MS even when the creator's phone sleeps
 * (the friend may need minutes to type it; SCRUM-371 re-review #2); only a room whose creator
 * never connected goes after ROOM_ABANDONED_MS. The code space is protected by the per-client
 * waiting-room cap in the Guard (WAITING_ROOMS_PER_CLIENT).
 */
export function isExpired(state: RoomState, now: number): boolean {
  if (now >= state.created + ROOM_MAX_AGE_MS) return true;
  if (state.phase === 'waiting' && now >= state.created + ROOM_WAIT_MS) return true;
  if (creatorNeverConnected(state) && now >= state.created + ROOM_ABANDONED_MS) return true;
  return state.emptySince !== null && now >= state.emptySince + ROOM_EMPTY_MS;
}

export type Admission =
  Readonly<{ kind: 'seat'; seat: Seat }> | Readonly<{ kind: 'no-game' | 'expired' | 'full' }>;

/** Who may connect with `tab`: own seat back, the free seat 2 while waiting, else full/no-game. */
export function admit(state: RoomState | null, tab: string, now: number): Admission {
  if (!state) return { kind: 'no-game' };
  if (isExpired(state, now)) return { kind: 'expired' };
  if (state.tabs[0] === tab) return { kind: 'seat', seat: 1 };
  if (state.tabs[1] === tab) return { kind: 'seat', seat: 2 };
  if (state.phase === 'waiting' && state.tabs[1] === null) return { kind: 'seat', seat: 2 };
  return { kind: 'full' };
}

function deal(state: RoomState, starter: Seat, rng: () => number): RoomState {
  return {
    ...state,
    phase: 'playing',
    game: newGame(state.size, rng, roomSet(state)),
    foundBy: Array.from({ length: state.size * 2 }, () => null),
    turn: starter,
    scores: [0, 0],
    closeAt: null,
    again: [false, false],
  };
}

/** A socket for `seat` is open (first join of seat 2, a reconnect or a reload). */
export function connect(
  state: RoomState,
  seat: Seat,
  tab: string,
  now: number,
  rng: () => number,
): Step {
  let s: RoomState = {
    ...state,
    present: put(state.present, seat, true),
    awaySince: put(state.awaySince, seat, null),
    emptySince: null,
  };
  if (seat === 2 && state.tabs[1] === null) {
    // Seat 2 joins: the board is shuffled now, seat 1 goes first.
    s = deal({ ...s, tabs: [state.tabs[0], tab] }, 1, rng);
    return { state: s, changed: true, ev: { k: 'joined', seat: 2 }, notes: [] };
  }
  const wasAway = at(state.awaySince, seat) !== null && !at(state.left, seat);
  const friendHere = at(s.present, other(seat));
  const notes: Note[] =
    wasAway && friendHere && state.phase !== 'closed'
      ? [{ to: other(seat), t: 'friend-back' }]
      : [];
  return { state: s, changed: true, notes };
}

/** The socket of `seat` closed without `leave` (network, tab closed, phone asleep). */
export function disconnect(state: RoomState, seat: Seat, now: number): Step {
  if (!at(state.present, seat)) return same(state);
  const present = put(state.present, seat, false);
  const s: RoomState = {
    ...state,
    present,
    awaySince: put(state.awaySince, seat, now),
    emptySince: present[0] || present[1] ? null : now,
  };
  const friend = other(seat);
  const notes: Note[] =
    (s.phase === 'playing' || s.phase === 'ended') && at(present, friend)
      ? [{ to: friend, t: 'friend-away' }]
      : [];
  return { state: s, changed: true, notes };
}

/** `leave`: seat 1 leaving a waiting room deletes it; otherwise the game is over for both. */
export function leave(state: RoomState, seat: Seat, now: number): Step {
  if (state.phase === 'waiting') return { state: null, changed: true, notes: [] };
  const present = put(state.present, seat, false);
  const s: RoomState = {
    ...state,
    phase: 'closed',
    closeAt: null,
    left: put(state.left, seat, true),
    present,
    awaySince: put(state.awaySince, seat, null),
    emptySince: present[0] || present[1] ? null : now,
  };
  const friend = other(seat);
  const notify = state.phase !== 'closed' && !at(state.left, friend);
  return { state: s, changed: true, notes: notify ? [{ to: friend, t: 'friend-left' }] : [] };
}

/**
 * A tap on card `i` by `seat`. Ignored (no change) unless the game is running, it is that
 * seat's turn, no miss is waiting to close, and the card is face down.
 */
export function flip(state: RoomState, seat: Seat, i: number, now: number): Step {
  const g = state.game;
  if (state.phase !== 'playing' || !g || state.turn !== seat || g.closing) return same(state);
  if (!Number.isInteger(i) || i < 0 || i >= g.cards.length) return same(state);
  if (g.found[i] || g.open.includes(i)) return same(state);
  const next = tapCard(g, i);
  if (next.foundPairs > g.foundPairs) {
    const scores = put(state.scores, seat, at(state.scores, seat) + 1);
    const before = state.foundBy ?? g.cards.map(() => null);
    const foundBy = before.map((by, k) => (next.found[k] && !g.found[k] ? seat : by));
    if (isFinished(next)) {
      const s: RoomState = { ...state, game: next, foundBy, scores, phase: 'ended' };
      return { state: s, changed: true, ev: { k: 'end' }, notes: [] };
    }
    // Pair: the player keeps it and plays again.
    return {
      state: { ...state, game: next, foundBy, scores },
      changed: true,
      ev: { k: 'pair', seat },
      notes: [],
    };
  }
  if (next.closing) {
    const s: RoomState = { ...state, game: next, closeAt: now + ROOM_CLOSE_MS };
    return { state: s, changed: true, ev: { k: 'miss', seat }, notes: [] };
  }
  return { state: { ...state, game: next }, changed: true, ev: { k: 'flip', i, seat }, notes: [] };
}

/** Winner seat, or null for a draw (possible with 6 and 10 pictures). */
export function winner(scores: readonly [number, number]): Seat | null {
  return scores[0] === scores[1] ? null : scores[0] > scores[1] ? 1 : 2;
}

/** Play again: when both pressed it, a new shuffled board; the loser starts, after a draw seat 2. */
export function playAgain(state: RoomState, seat: Seat, rng: () => number): Step {
  if (state.phase !== 'ended' || at(state.again, seat)) return same(state);
  const again = put(state.again, seat, true);
  if (!(again[0] && again[1])) {
    return { state: { ...state, again }, changed: true, ev: { k: 'again', seat }, notes: [] };
  }
  const w = winner(state.scores);
  const starter: Seat = w === null ? 2 : other(w);
  return { state: deal(state, starter, rng), changed: true, ev: { k: 'start' }, notes: [] };
}

/** The next time `tick` has something to do (miss closes, away too long, deletion), or null. */
export function nextDeadline(state: RoomState): number {
  const times = [state.created + ROOM_MAX_AGE_MS];
  if (state.phase === 'waiting') times.push(state.created + ROOM_WAIT_MS);
  if (creatorNeverConnected(state)) times.push(state.created + ROOM_ABANDONED_MS);
  if (state.closeAt !== null) times.push(state.closeAt);
  if (state.emptySince !== null) times.push(state.emptySince + ROOM_EMPTY_MS);
  if (state.phase === 'playing' || state.phase === 'ended') {
    for (const a of state.awaySince) if (a !== null) times.push(a + ROOM_AWAY_MS);
  }
  return Math.min(...times);
}

/** Apply everything that is due at `now` (alarm). */
export function tick(state: RoomState, now: number): Step {
  if (isExpired(state, now)) return { state: null, changed: true, notes: [] };
  let s = state;
  let ev: RoomEvent | undefined;
  const notes: Note[] = [];
  if (s.closeAt !== null && now >= s.closeAt && s.game) {
    // The miss closes and the turn passes.
    const turn = other(s.turn);
    s = { ...s, game: closeMiss(s.game), closeAt: null, turn };
    ev = { k: 'turn', seat: turn };
  }
  if (s.phase === 'playing' || s.phase === 'ended') {
    for (const seat of [1, 2] as const) {
      const away = at(s.awaySince, seat);
      if (away !== null && now >= away + ROOM_AWAY_MS) {
        // Away for 10 min counts as leaving.
        s = { ...s, phase: 'closed', closeAt: null, left: put(s.left, seat, true) };
        if (at(s.present, other(seat))) notes.push({ to: other(seat), t: 'friend-left' });
        break;
      }
    }
  }
  return s === state ? same(state) : { state: s, changed: true, ev, notes };
}

/** Seats with an open socket, as the Durable Object sees them (fixes flags after a restart). */
export function reconcile(state: RoomState, connected: ReadonlySet<Seat>, now: number): RoomState {
  let s = state;
  for (const seat of [1, 2] as const) {
    if (at(s.present, seat) && !connected.has(seat)) s = disconnect(s, seat, now).state ?? s;
  }
  return s;
}

// Step-1 stub (SCRUM-437): the v4 two-seat state shown in the v5 snapshot shape.
function seatViews(state: RoomState): RoomSnapshot['seats'] {
  return ([1, 2] as const)
    .filter((seat) => at(state.tabs, seat) !== null)
    .map((seat) => ({
      seat,
      look: null,
      presence: at(state.left, seat) ? 'left' : at(state.present, seat) ? 'here' : 'away',
      pairs: at(state.scores, seat),
      ready: state.phase === 'waiting' || at(state.again, seat),
    }));
}

/** What `seat` sees: only open and found cards carry their picture (hidden faces never leave the server). */
export function snapshot(state: RoomState, you: Seat): RoomSnapshot {
  const g = state.game;
  const board: CardView[] = g
    ? g.cards.map((p, i) =>
        g.found[i]
          ? { p, found: true, by: state.foundBy?.[i] ?? null }
          : g.open.includes(i)
            ? { p, found: false }
            : null,
      )
    : [];
  return {
    code: state.code,
    size: state.size,
    set: roomSet(state),
    phase: state.phase,
    you,
    board,
    open: g ? [...g.open] : [],
    closing: g?.closing ?? false,
    turn: state.turn,
    seats: seatViews(state),
    result:
      state.phase === 'ended'
        ? { pairs: ([1, 2] as const).map((seat) => ({ seat, pairs: at(state.scores, seat) })) }
        : null,
  };
}
