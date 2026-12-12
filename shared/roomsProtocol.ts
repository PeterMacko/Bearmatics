// SCRUM-368: the messages between the app and the `bearmatics-rooms` Worker (2-player Pexeso).
// One module for both sides. Every JSON message carries `v` = ROOMS_PROTOCOL_VERSION; a client
// with another version gets `{ t: 'version' }` and is closed (previews share one rooms Worker,
// so old and new app versions must never meet in a room). The heartbeat is the plain text
// "hb" -> "hb-ok" (answered by Cloudflare without waking the room), not a JSON message.
// Protocol 3 (SCRUM-391): the creator's card set (`set`, SCRUM-386) is part of the create
// address and of every state message; the server deals that set's pictures.
import { isPexesoSet, type PexesoSet } from '../src/logic/pexeso';

/** Bump on every incompatible change of the messages or the game rules. */
export const ROOMS_PROTOCOL_VERSION = 3;

/** Room codes: exactly 4 digits 0000-9999. */
export const ROOM_CODE_RE = /^[0-9]{4}$/;
/** Random per-tab player id (kept in sessionStorage; never a name or an account id). */
export const TAB_ID_RE = /^[a-z0-9]{12,32}$/;

export const ROOM_SIZES = [6, 10, 15] as const;
export type RoomSize = (typeof ROOM_SIZES)[number];
export const isRoomSize = (n: unknown): n is RoomSize => ROOM_SIZES.includes(n as RoomSize);

export type Seat = 1 | 2;

/** Two open cards that are not a pair stay open this long, then the turn passes. */
export const ROOM_CLOSE_MS = 1500;
/** A code is joinable for 10 min; a friend away for 10 min has left; a room with nobody in it for 10 min is deleted. */
export const ROOM_WAIT_MS = 10 * 60_000;
export const ROOM_AWAY_MS = 10 * 60_000;
export const ROOM_EMPTY_MS = 10 * 60_000;
/** Every room is deleted at most 2 h after it was created. */
export const ROOM_MAX_AGE_MS = 2 * 60 * 60_000;
/** More than this many wrong join codes per minute from one client are refused (`slow-down`). */
export const WRONG_JOINS_PER_MINUTE = 20;
/**
 * More than this many new rooms per minute from one client are refused (`slow-down`). One
 * client = one address (a whole class or family behind one IPv4 shares it).
 */
export const CREATES_PER_MINUTE = 30;
/**
 * At most this many waiting rooms (code shown, nobody joined yet) per client at a time; one
 * more create is refused (`slow-down`) until one is joined, left or expired. 10 leaves room
 * for a class behind one school IPv4 starting games together, and still keeps one client from
 * holding the code space: 10,000 codes / 10 = 1,000 distinct addresses needed to fill it.
 */
export const WAITING_ROOMS_PER_CLIENT = 10;
/**
 * A waiting room whose creator never connected is deleted after this. A creator whose socket
 * closed later (phone locked) keeps the code for the full ROOM_WAIT_MS.
 */
export const ROOM_ABANDONED_MS = 60_000;

/** WebSocket close codes (custom range). The client must not reconnect after any of them. */
export const CLOSE = {
  /** The same player connected again (new socket); the old socket is closed with this. */
  replaced: 4000,
  /** The room was deleted (waiting too long, everybody gone, 2 h). */
  closed: 4001,
  full: 4002,
  version: 4003,
  noGame: 4004,
  /** The player sent `leave`. */
  left: 4005,
  slowDown: 4006,
  bad: 4007,
} as const;

/**
 * `?op=create&size=6&set=classic` or `?op=join&code=1234` (also used to come back to one's own
 * seat). Joining needs no set: the room has the creator's.
 */
export type ConnectParams =
  | Readonly<{ op: 'create'; size: RoomSize; set: PexesoSet; tab: string }>
  | Readonly<{ op: 'join'; code: string; tab: string }>;

/** Query string for the WebSocket address `/ws?...` (includes the protocol version). */
export function connectQuery(p: ConnectParams): string {
  const q = new URLSearchParams({ v: String(ROOMS_PROTOCOL_VERSION), op: p.op, tab: p.tab });
  if (p.op === 'create') {
    q.set('size', String(p.size));
    q.set('set', p.set);
  } else q.set('code', p.code);
  return q.toString();
}

/** Strict parse of the connect query (the Worker does this before touching any room). */
export function parseConnectQuery(search: URLSearchParams): ConnectParams | 'version' | 'bad' {
  if (search.get('v') !== String(ROOMS_PROTOCOL_VERSION)) return 'version';
  const tab = search.get('tab') ?? '';
  if (!TAB_ID_RE.test(tab)) return 'bad';
  const op = search.get('op');
  if (op === 'create') {
    const size = Number(search.get('size'));
    if (!isRoomSize(size) || search.get('size') !== String(size)) return 'bad';
    // Exactly one `set`, exactly one of PEXESO_SETS (missing, unknown or `Classic` = bad).
    const sets = search.getAll('set');
    const set = sets[0];
    return sets.length === 1 && isPexesoSet(set) ? { op, size, set, tab } : 'bad';
  }
  if (op === 'join') {
    const code = search.get('code') ?? '';
    return ROOM_CODE_RE.test(code) ? { op, code, tab } : 'bad';
  }
  return 'bad';
}

// ---------------------------------------------------------------- client -> server

export type ClientMessage =
  | Readonly<{ v: number; t: 'flip'; i: number }>
  | Readonly<{ v: number; t: 'again' }>
  | Readonly<{ v: number; t: 'leave' }>
  /** Clock/latency sample: the server answers `pong` with the same `c`. */
  | Readonly<{ v: number; t: 'ping'; c: number }>;

export type ClientMessageBody =
  | Readonly<{ t: 'flip'; i: number }>
  | Readonly<{ t: 'again' }>
  | Readonly<{ t: 'leave' }>
  | Readonly<{ t: 'ping'; c: number }>;

/** Parse one message from a client; `version` for another protocol version, null for junk. */
export function parseClientMessage(raw: unknown): ClientMessage | 'version' | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null || Array.isArray(m)) return null;
  const o = m as Record<string, unknown>;
  if (o.v !== ROOMS_PROTOCOL_VERSION) return 'version';
  if (o.t === 'flip') return Number.isInteger(o.i) ? { v: o.v, t: 'flip', i: o.i as number } : null;
  if (o.t === 'again' || o.t === 'leave') return { v: o.v, t: o.t };
  if (o.t === 'ping') return Number.isFinite(o.c) ? { v: o.v, t: 'ping', c: o.c as number } : null;
  return null;
}

// ---------------------------------------------------------------- server -> client

/**
 * A card as clients see it: null = face down (its picture is never sent), else picture + found;
 * a found card also says which seat found its pair (`by`, protocol 2 / SCRUM-373: the colour and
 * shape marks on both screens; null only in rooms stored before protocol 2).
 */
export type CardView =
  | null
  | Readonly<{ p: string; found: false }>
  | Readonly<{ p: string; found: true; by: Seat | null }>;

export type RoomPhase =
  /** Seat 2 has not joined yet (the code is shown). */
  | 'waiting'
  | 'playing'
  /** All pairs found; `result` is set; both may press Play again. */
  | 'ended'
  /** A player left (or was away 10 min): the game is over for good. */
  | 'closed';

/** Where the other player is: not joined yet, connected, disconnected (waiting), or gone. */
export type FriendStatus = 'none' | 'here' | 'away' | 'left';

export type RoomSnapshot = Readonly<{
  code: string;
  size: RoomSize;
  /** The room's card set (the creator chose it; both seats show its faces and backs). */
  set: PexesoSet;
  phase: RoomPhase;
  /** Your seat. Seat 1 created the room. */
  you: Seat;
  /** Empty while waiting. */
  board: readonly CardView[];
  /** Face-up cards that are not found yet (0, 1 or 2 indices). */
  open: readonly number[];
  /** A miss is shown; the server closes it after ROOM_CLOSE_MS and passes the turn. */
  closing: boolean;
  turn: Seat;
  /** Pairs per seat: [seat 1, seat 2]. */
  scores: readonly [number, number];
  /** Pressed Play again: [seat 1, seat 2]. */
  again: readonly [boolean, boolean];
  /** Set when phase is 'ended': the winner seat or null for a draw. */
  result: null | Readonly<{ winner: Seat | null }>;
  friend: FriendStatus;
}>;

/** What just happened (for sounds/animation); the snapshot is always the full truth. */
export type RoomEvent =
  | Readonly<{ k: 'joined' }>
  | Readonly<{ k: 'flip'; i: number; seat: Seat }>
  | Readonly<{ k: 'pair'; seat: Seat }>
  | Readonly<{ k: 'miss'; seat: Seat }>
  | Readonly<{ k: 'turn'; seat: Seat }>
  | Readonly<{ k: 'end' }>
  | Readonly<{ k: 'again'; seat: Seat }>
  | Readonly<{ k: 'new-game' }>;

export type ServerMessage =
  | Readonly<{ v: number; t: 'state'; s: RoomSnapshot; ev?: RoomEvent; now: number }>
  | Readonly<{ v: number; t: 'pong'; c: number; now: number }>
  | Readonly<{ v: number; t: 'friend-away' }>
  | Readonly<{ v: number; t: 'friend-back' }>
  | Readonly<{ v: number; t: 'friend-left' }>
  /** Terminal answers (the socket is closed right after; do not reconnect). */
  | Readonly<{ v: number; t: 'full' }>
  | Readonly<{ v: number; t: 'no-game' }>
  | Readonly<{ v: number; t: 'expired' }>
  | Readonly<{ v: number; t: 'slow-down' }>
  | Readonly<{ v: number; t: 'version' }>
  | Readonly<{ v: number; t: 'bad' }>;

export type ServerMessageType = ServerMessage['t'];

/** Messages after which the server closes the socket and the client must not reconnect. */
export const TERMINAL_MESSAGES = [
  'full',
  'no-game',
  'expired',
  'slow-down',
  'version',
  'bad',
] as const;
export type TerminalReason = (typeof TERMINAL_MESSAGES)[number];

export const encode = (m: Record<string, unknown> & { t: string }): string =>
  JSON.stringify({ v: ROOMS_PROTOCOL_VERSION, ...m });

/**
 * Parse a server message on the client; `version` when the server speaks another version, null
 * for junk (also a state message without a valid card set).
 */
export function parseServerMessage(raw: unknown): ServerMessage | 'version' | null {
  if (typeof raw !== 'string') return null;
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null || typeof (m as { t?: unknown }).t !== 'string')
    return null;
  const o = m as ServerMessage;
  if (o.t === 'version') return 'version';
  if (o.v !== ROOMS_PROTOCOL_VERSION) return 'version';
  if (o.t === 'state') {
    const snap: unknown = (o as { s?: unknown }).s;
    if (typeof snap !== 'object' || snap === null) return null;
    if (!isPexesoSet((snap as { set?: unknown }).set)) return null;
  }
  return o;
}
