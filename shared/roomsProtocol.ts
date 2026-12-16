// SCRUM-368: the messages between the app and the `bearmatics-rooms` Worker (2-player Pexeso).
// One module for both sides. Every JSON message carries `v` = ROOMS_PROTOCOL_VERSION; a client
// with another version gets `{ t: 'version' }` and is closed (previews share one rooms Worker,
// so old and new app versions must never meet in a room). The heartbeat is the plain text
// "hb" -> "hb-ok" (answered by Cloudflare without waking the room), not a JSON message.
// Protocol 3 (SCRUM-391): the creator's card set (`set`, SCRUM-386) is part of the create
// address and of every state message; the server deals that set's pictures.
// Protocol 4 (SCRUM-426/429): a create says `public=0|1`; public waiting games are listed to
// every open hub over one lobby socket (`/lobby?v=4`, see LobbyMessage); a join tapped in that
// list says `from=list` (a listed code never counts as a wrong join).
// Protocol 5 (SCRUM-434/437): 2-4 seats. Seats are taken in join order (lowest free seat);
// the creator starts the game from the waiting room (`start`); each seat may carry the
// player's bear look (`look=<fur>.<background>.<head>.<neck>.<eyes>`, absent = guest); the
// snapshot lists the taken seats (look, presence, pairs, ready) instead of the 2-seat tuples;
// the creator leaving the waiting room ends it for everyone (`cancelled`); a lobby row says
// how many seats are taken (`players`). The creator's Play again counts like a create (per-client
// waiting/public limits); refused = the non-terminal `again-slow-down` to the creator only.
import { LOOK_PARTS, validLook, type BearLook } from './bearLook';
import { isPexesoSet, type PexesoSet } from '../src/logic/pexeso';

/** Bump on every incompatible change of the messages or the game rules. */
export const ROOMS_PROTOCOL_VERSION = 5;
/** Seats per room (the creator is seat 1). */
export const ROOM_SEATS = 4;
/** At most this many public games are sent to hubs (longest waiting first). */
export const LOBBY_MAX_SHOWN = 12;
/** Public waiting games per client / in total; one more public create = `slow-down`. */
export const PUBLIC_WAITING_PER_CLIENT = 3;
export const PUBLIC_WAITING_TOTAL = 30;

/** Room codes: exactly 4 digits 0000-9999. */
export const ROOM_CODE_RE = /^[0-9]{4}$/;
/** Random per-tab player id (kept in sessionStorage; never a name or an account id). */
export const TAB_ID_RE = /^[a-z0-9]{12,32}$/;

export const ROOM_SIZES = [6, 10, 15] as const;
export type RoomSize = (typeof ROOM_SIZES)[number];
export const isRoomSize = (n: unknown): n is RoomSize => ROOM_SIZES.includes(n as RoomSize);

export type Seat = 1 | 2 | 3 | 4;
export const SEATS: readonly Seat[] = [1, 2, 3, 4];
export const isSeat = (n: unknown): n is Seat => SEATS.includes(n as Seat);

/** Two open cards that are not a pair stay open this long, then the turn passes. */
export const ROOM_CLOSE_MS = 1500;
/** A code is joinable for 10 min; a friend away for 10 min has left; a room with nobody in it for 10 min is deleted. */
export const ROOM_WAIT_MS = 10 * 60_000;
export const ROOM_AWAY_MS = 10 * 60_000;
export const ROOM_EMPTY_MS = 10 * 60_000;
/** Every room is deleted at most 2 h after it was created. */
export const ROOM_MAX_AGE_MS = 2 * 60 * 60_000;
/**
 * A game that ended while the creator (seat 1) had left: nobody can open the next waiting room,
 * so the room closes this long after the end (the others keep their end screen meanwhile, then
 * get `cancelled`).
 */
export const ROOM_CREATOR_GONE_MS = 2 * 60_000;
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
  /** The creator left the waiting room: the room is gone for everyone. */
  cancelled: 4008,
} as const;

/**
 * `?op=create&size=6&set=classic&public=0` or `?op=join&code=1234` (also used to come back to
 * one's own seat). Joining needs no set: the room has the creator's. A join tapped in the public
 * games list adds `from=list` (`listed: true`); a rejoin after a reload is never listed.
 * `look` (protocol 5): the signed-in player's bear parts, or null for a guest (no `look`).
 * Nothing else from the account is ever sent.
 */
export type ConnectParams =
  | Readonly<{
      op: 'create';
      size: RoomSize;
      set: PexesoSet;
      public: boolean;
      tab: string;
      look: BearLook | null;
    }>
  | Readonly<{
      op: 'join';
      code: string;
      tab: string;
      listed?: boolean;
      look: BearLook | null;
    }>;

/** `fur.background.head.neck.eyes`, e.g. `2.0.3.0.1`. */
export const encodeLook = (look: BearLook): string => LOOK_PARTS.map((p) => look[p]).join('.');

const LOOK_RE =
  /^(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)$/;

/** Strict parse of a `look` value: exactly 5 decimal ints (no signs/leading zeros), each in range. */
export function parseLook(raw: string): BearLook | null {
  const m = LOOK_RE.exec(raw);
  if (!m) return null;
  const look = {} as Record<string, number>;
  LOOK_PARTS.forEach((part, i) => {
    look[part] = Number(m[i + 1]);
  });
  return validLook(look) ? (look as BearLook) : null;
}

/** Query string for the WebSocket address `/ws?...` (includes the protocol version). */
export function connectQuery(p: ConnectParams): string {
  const q = new URLSearchParams({ v: String(ROOMS_PROTOCOL_VERSION), op: p.op, tab: p.tab });
  if (p.op === 'create') {
    q.set('size', String(p.size));
    q.set('set', p.set);
    q.set('public', p.public ? '1' : '0');
  } else {
    q.set('code', p.code);
    if (p.listed) q.set('from', 'list');
  }
  // A look the app holds but that is out of range is never sent (the server would say `bad`).
  if (p.look && validLook(p.look)) q.set('look', encodeLook(p.look));
  return q.toString();
}

/** Strict parse of the connect query (the Worker does this before touching any room). */
export function parseConnectQuery(search: URLSearchParams): ConnectParams | 'version' | 'bad' {
  if (search.get('v') !== String(ROOMS_PROTOCOL_VERSION)) return 'version';
  const tab = search.get('tab') ?? '';
  if (!TAB_ID_RE.test(tab)) return 'bad';
  // `look` is either absent (guest) or exactly one valid look.
  const looks = search.getAll('look');
  if (looks.length > 1) return 'bad';
  const look = looks.length === 1 ? parseLook(looks[0]) : null;
  if (looks.length === 1 && !look) return 'bad';
  const op = search.get('op');
  if (op === 'create') {
    const size = Number(search.get('size'));
    if (!isRoomSize(size) || search.get('size') !== String(size)) return 'bad';
    // Exactly one `set`, exactly one of PEXESO_SETS (missing, unknown or `Classic` = bad).
    const sets = search.getAll('set');
    const set = sets[0];
    if (sets.length !== 1 || !isPexesoSet(set)) return 'bad';
    // Exactly one `public`, `0` or `1` (missing, repeated or anything else = bad).
    const pub = search.getAll('public');
    if (pub.length !== 1 || (pub[0] !== '0' && pub[0] !== '1')) return 'bad';
    return { op, size, set, public: pub[0] === '1', tab, look };
  }
  if (op === 'join') {
    const code = search.get('code') ?? '';
    if (!ROOM_CODE_RE.test(code)) return 'bad';
    // `from` is either absent or exactly one `list`.
    const from = search.getAll('from');
    if (from.length === 0) return { op, code, tab, look };
    return from.length === 1 && from[0] === 'list' ? { op, code, tab, listed: true, look } : 'bad';
  }
  return 'bad';
}

// ---------------------------------------------------------------- lobby (public games list)

/**
 * One listed public game: its join code, size, card set and how many seats are taken (1-3).
 * Nothing else, ever (SCRUM-426 AC8, SCRUM-434 AC9).
 */
export type LobbyGame = Readonly<{
  code: string;
  size: RoomSize;
  set: PexesoSet;
  players: 1 | 2 | 3;
}>;
export const isLobbyPlayers = (n: unknown): n is LobbyGame['players'] =>
  n === 1 || n === 2 || n === 3;

/** Lobby address query: `v=5`. */
export function lobbyQuery(): string {
  return new URLSearchParams({ v: String(ROOMS_PROTOCOL_VERSION) }).toString();
}

/** Strict parse of the lobby query: exactly `v=<version>`, nothing else. */
export function parseLobbyQuery(search: URLSearchParams): 'ok' | 'version' | 'bad' {
  if (search.get('v') !== String(ROOMS_PROTOCOL_VERSION)) return 'version';
  const keys = [...search.keys()];
  return keys.length === 1 ? 'ok' : 'bad';
}

/**
 * Server -> hub, the ONLY lobby message besides `version`: the full list of shown games in
 * order (longest waiting first), at most LOBBY_MAX_SHOWN.
 */
export type LobbyMessage = Readonly<{ v: number; t: 'lobby'; games: readonly LobbyGame[] }>;

/** `{"v":5,"t":"lobby","games":[{"code","size","set","players"}]}` with exactly these keys. */
export function encodeLobby(games: readonly LobbyGame[]): string {
  return JSON.stringify({
    v: ROOMS_PROTOCOL_VERSION,
    t: 'lobby',
    games: games.map((g) => ({ code: g.code, size: g.size, set: g.set, players: g.players })),
  });
}

const sameKeys = (o: object, keys: readonly string[]) => {
  const k = Object.keys(o);
  return k.length === keys.length && keys.every((x) => Object.hasOwn(o, x));
};

/** Strict parse on the client: exact keys, valid code/size/set, <= LOBBY_MAX_SHOWN games; else null. */
export function parseLobbyMessage(raw: unknown): LobbyMessage | 'version' | null {
  if (typeof raw !== 'string' || raw.length > 4000) return null;
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null || Array.isArray(m)) return null;
  const o = m as Record<string, unknown>;
  if (o.t === 'version') return 'version';
  if (o.v !== ROOMS_PROTOCOL_VERSION) return typeof o.t === 'string' ? 'version' : null;
  if (o.t !== 'lobby' || !sameKeys(o, ['v', 't', 'games'])) return null;
  const list = o.games;
  if (!Array.isArray(list) || list.length > LOBBY_MAX_SHOWN) return null;
  const games: LobbyGame[] = [];
  const seen = new Set<string>();
  for (const g of list as unknown[]) {
    if (typeof g !== 'object' || g === null || Array.isArray(g)) return null;
    const x = g as Record<string, unknown>;
    if (!sameKeys(x, ['code', 'size', 'set', 'players'])) return null;
    if (typeof x.code !== 'string' || !ROOM_CODE_RE.test(x.code) || seen.has(x.code)) return null;
    if (!isRoomSize(x.size) || !isPexesoSet(x.set) || !isLobbyPlayers(x.players)) return null;
    seen.add(x.code);
    games.push({ code: x.code, size: x.size, set: x.set, players: x.players });
  }
  return { v: ROOMS_PROTOCOL_VERSION, t: 'lobby', games };
}

// ---------------------------------------------------------------- client -> server

export type ClientMessage =
  | Readonly<{ v: number; t: 'flip'; i: number }>
  | Readonly<{ v: number; t: 'again' }>
  | Readonly<{ v: number; t: 'leave' }>
  /** Clock/latency sample: the server answers `pong` with the same `c`. */
  | Readonly<{ v: number; t: 'ping'; c: number }>
  /** Seat 1 in the waiting room: start the game (ignored from others / with < 2 ready seats). */
  | Readonly<{ v: number; t: 'start' }>;

export type ClientMessageBody =
  | Readonly<{ t: 'flip'; i: number }>
  | Readonly<{ t: 'again' }>
  | Readonly<{ t: 'leave' }>
  | Readonly<{ t: 'ping'; c: number }>
  | Readonly<{ t: 'start' }>;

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
  if (o.t === 'again' || o.t === 'leave' || o.t === 'start') return { v: o.v, t: o.t };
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
  /** The code is shown; players join; seat 1 presses Start (also again after Play again). */
  | 'waiting'
  | 'playing'
  /** All pairs found; `result` is set; everyone may press Play again. */
  | 'ended'
  /** Fewer than 2 players are left (or the room was deleted): the game is over for good. */
  | 'closed';

/** A seat's player: connected, disconnected (seat kept up to ROOM_AWAY_MS), or gone. */
export type SeatPresence = 'here' | 'away' | 'left';
export const SEAT_PRESENCES: readonly SeatPresence[] = ['here', 'away', 'left'];

export type SeatView = Readonly<{
  seat: Seat;
  /** The player's bear parts; null = guest (the app draws the plain bear). */
  look: BearLook | null;
  presence: SeatPresence;
  /** Pairs found in this game (0 in the waiting room). */
  pairs: number;
  /**
   * In the room for the next Start: true for every seat in the first waiting room; after a
   * game, true once that player pressed Play again (or joined fresh).
   */
  ready: boolean;
}>;

export type RoomSnapshot = Readonly<{
  code: string;
  size: RoomSize;
  /** The room's card set (the creator chose it; every seat shows its faces and backs). */
  set: PexesoSet;
  phase: RoomPhase;
  /** Your seat. Seat 1 created the room. */
  you: Seat;
  /** Taken seats only, in seat order (free seats are absent). */
  seats: readonly SeatView[];
  /** Empty while waiting. */
  board: readonly CardView[];
  /** Face-up cards that are not found yet (0, 1 or 2 indices). */
  open: readonly number[];
  /** A miss is shown; the server closes it after ROOM_CLOSE_MS and passes the turn. */
  closing: boolean;
  turn: Seat;
  /**
   * The last finished game: pairs per seat that played it; kept through the next waiting
   * room until Start.
   */
  result: null | Readonly<{ pairs: readonly Readonly<{ seat: Seat; pairs: number }>[] }>;
}>;

/** What just happened (for sounds/animation/announcements); the snapshot is always the full truth. */
export type RoomEvent =
  | Readonly<{ k: 'joined'; seat: Seat }>
  | Readonly<{ k: 'left'; seat: Seat }>
  | Readonly<{ k: 'away'; seat: Seat }>
  | Readonly<{ k: 'back'; seat: Seat }>
  | Readonly<{ k: 'start' }>
  | Readonly<{ k: 'flip'; i: number; seat: Seat }>
  | Readonly<{ k: 'pair'; seat: Seat }>
  | Readonly<{ k: 'miss'; seat: Seat }>
  | Readonly<{ k: 'turn'; seat: Seat }>
  | Readonly<{ k: 'end' }>
  | Readonly<{ k: 'again'; seat: Seat }>;

export type ServerMessage =
  | Readonly<{ v: number; t: 'state'; s: RoomSnapshot; ev?: RoomEvent; now: number }>
  | Readonly<{ v: number; t: 'pong'; c: number; now: number }>
  /**
   * SCRUM-437 review #1/#2 (NOT terminal, the socket stays open): only to the creator whose
   * Play again could not open the next waiting room because too many games are waiting (the
   * per-client limits). The room stays `ended` for everyone; the creator may press again later.
   */
  | Readonly<{ v: number; t: 'again-slow-down' }>
  /** Terminal answers (the socket is closed right after; do not reconnect). */
  | Readonly<{ v: number; t: 'full' }>
  | Readonly<{ v: number; t: 'no-game' }>
  | Readonly<{ v: number; t: 'expired' }>
  | Readonly<{ v: number; t: 'slow-down' }>
  | Readonly<{ v: number; t: 'version' }>
  | Readonly<{ v: number; t: 'bad' }>
  /** The creator left the waiting room (or the ended game): the room is gone. */
  | Readonly<{ v: number; t: 'cancelled' }>;

export type ServerMessageType = ServerMessage['t'];

/** Messages after which the server closes the socket and the client must not reconnect. */
export const TERMINAL_MESSAGES = [
  'full',
  'no-game',
  'expired',
  'slow-down',
  'version',
  'bad',
  'cancelled',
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
    if (!isSnapshot((o as { s?: unknown }).s)) return null;
  }
  return o;
}

const isSeatView = (x: unknown): x is SeatView => {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return false;
  const o = x as Record<string, unknown>;
  return (
    isSeat(o.seat) &&
    (o.look === null || validLook(o.look)) &&
    SEAT_PRESENCES.includes(o.presence as SeatPresence) &&
    Number.isInteger(o.pairs) &&
    (o.pairs as number) >= 0 &&
    typeof o.ready === 'boolean'
  );
};

/**
 * Shape check of a v5 snapshot (the server is trusted for the game rules; this only keeps junk
 * and older shapes out of the screens): a valid set and size, `you`/`turn` seats, `seats` in
 * strict seat order containing `you`, arrays for board/open, result null or pairs per seat.
 */
function isSnapshot(snap: unknown): snap is RoomSnapshot {
  if (typeof snap !== 'object' || snap === null || Array.isArray(snap)) return false;
  const o = snap as Record<string, unknown>;
  if (!isPexesoSet(o.set) || !isRoomSize(o.size) || typeof o.code !== 'string') return false;
  if (!isSeat(o.you) || !isSeat(o.turn)) return false;
  if (!['waiting', 'playing', 'ended', 'closed'].includes(o.phase as string)) return false;
  if (!Array.isArray(o.seats) || o.seats.length > ROOM_SEATS) return false;
  let prev = 0;
  for (const v of o.seats as unknown[]) {
    if (!isSeatView(v) || v.seat <= prev) return false;
    prev = v.seat;
  }
  if (!(o.seats as SeatView[]).some((v) => v.seat === o.you)) return false;
  if (!Array.isArray(o.board) || !Array.isArray(o.open) || typeof o.closing !== 'boolean')
    return false;
  if (o.result !== null) {
    const r = o.result as { pairs?: unknown };
    if (typeof r !== 'object' || !Array.isArray(r.pairs)) return false;
    for (const p of r.pairs as unknown[]) {
      const x = p as { seat?: unknown; pairs?: unknown } | null;
      if (typeof x !== 'object' || x === null || !isSeat(x.seat) || !Number.isInteger(x.pairs))
        return false;
    }
  }
  return true;
}
