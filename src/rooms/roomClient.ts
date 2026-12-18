// SCRUM-368: the app's connection to a 2-player Pexeso room on the `bearmatics-rooms` Worker.
// No UI here: screens subscribe to typed events. Reconnect rules proven in the SCRUM-338 spike:
// heartbeat every 4 s ("hb" -> "hb-ok"), nothing heard for 9 s -> drop and reconnect; when the
// page becomes visible or the device comes online, send a heartbeat and reconnect if no answer
// in 2.5 s; 5 s connect timeout; reconnect backoff 250 ms doubling, capped at 2 s. A reconnect
// uses the same tab id, so the server gives back the same seat and a full snapshot.
// Protocol 5 (SCRUM-437): 2-4 seats; who joined/left/is away arrives as `state` events (`ev`)
// on the seats list; the creator starts the game with `start()`; `cancelled` is terminal.
// Protocol 6 (SCRUM-447): a room plays Pexeso or a Trail race (`sendLine`).
// Protocol 7 (SCRUM-456): ONE `create(game, settings, ...)` for every game and ONE
// `setSettings(settings)` (creator, waiting room) instead of `createTrail` / `setLevel`. The race clock runs on SERVER time: `serverNow()` = this device's
// clock + the offset learned from the server's `now` (best = lowest round-trip ping sample).
import type { BearLook } from '../../shared/bearLook';
import {
  CLOSE,
  connectQuery,
  ROOM_AWAY_MS,
  encode,
  parseServerMessage,
  settingsOrDefaults,
  TERMINAL_MESSAGES,
  type ClientMessageBody,
  type ConnectParams,
  type RoomEvent,
  type RoomGame,
  type RoomSettings,
  type RoomSnapshot,
  type SettingsOf,
  type TerminalReason,
} from '../../shared/roomsProtocol';

export const HEARTBEAT_MS = 4000;
export const SILENCE_MS = 9000;
export const WAKE_ANSWER_MS = 2500;
export const CONNECT_TIMEOUT_MS = 5000;
export const BACKOFF_MAX_MS = 2000;
/**
 * SCRUM-371: attempts in a row that never opened before the room was ever reached (403/404/426
 * and Worker errors arrive in browsers as a plain 1006 close): then end as `unreachable`.
 */
export const MAX_FAILED_OPENS = 8;
/** After the room was reached once: keep trying while the server keeps the seat (10 min away). */
export const GIVE_UP_MS = ROOM_AWAY_MS;

/** Why the room connection stopped for good (the client does not reconnect after these). */
export type EndReason =
  | TerminalReason
  /** This tab sent `leave` (or `close()` was called). */
  | 'left'
  /** Another tab with the same tab id took the seat. */
  | 'replaced'
  /**
   * SCRUM-371: the rooms server could not be reached (refused or no network for too long), or
   * a create attempt failed before the room's first state (never sent twice: no orphan rooms).
   * The app shows "can't connect".
   */
  | 'unreachable';

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'ended';

export type RoomClientEvent =
  | Readonly<{ type: 'state'; state: RoomSnapshot; ev?: RoomEvent }>
  | Readonly<{ type: 'status'; status: ConnectionStatus }>
  /** Terminal: `version` = this app is older/newer than the rooms server ("can't connect"). */
  | Readonly<{ type: 'ended'; reason: EndReason }>
  /** Answer to `ping()`: round trip in ms and the server clock. */
  | Readonly<{ type: 'pong'; rttMs: number; serverNow: number }>
  /**
   * SCRUM-437 (not terminal): this creator's Play again was refused (too many games waiting);
   * the room stays ended, the connection stays open. Show the slow-down text on the end screen.
   */
  | Readonly<{ type: 'again-slow-down' }>;

/** The parts of the browser WebSocket the client uses (a fake in tests, Node's in the probe). */
export type SocketLike = {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
};
export type SocketFactory = (url: string) => SocketLike;

/** Page lifecycle hooks (visibilitychange/online); null outside a browser. */
export type PageHooks = {
  onWake(fn: () => void): () => void;
};

export type RoomClientOptions = Readonly<{
  /** Rooms Worker base address, e.g. `wss://bearmatics-rooms.pro22.workers.dev` (see roomsUrl). */
  url: string;
  /** Random per-tab id (see tabId). */
  tab: string;
  socket?: SocketFactory;
  page?: PageHooks | null;
  now?: () => number;
}>;

export type RoomClient = {
  /**
   * Start a new room of `game` with its starting `settings` (Pexeso `{size, set}`, Trail race
   * `{level}`; the creator may change them in the waiting room), public (listed in the public
   * games list while it waits) or private; the code arrives in the first `state`.
   * `look`: the signed-in player's bear (sent as `look=`), null for a guest.
   */
  create<G extends RoomGame>(
    game: G,
    settings: SettingsOf<G>,
    isPublic: boolean,
    look: BearLook | null,
  ): void;
  /**
   * Join a friend's room (or come back to one's own seat after a reload). `listed`: the code was
   * tapped in the public games list (sent once as `from=list`; reconnects never send it).
   * `look`: as in create (a rejoin may send it too; the server keeps the seat's first look).
   */
  join(code: string, opts?: Readonly<{ listed?: boolean; look?: BearLook | null }>): void;
  flip(index: number): void;
  /**
   * Seat 1, waiting room: the full settings of the room's game for the next Start (the server
   * ignores it from anyone else, outside the waiting room, when invalid, unchanged or sooner
   * than 0.5 s after the last accepted change; the snapshot always holds the room's value).
   */
  setSettings(settings: RoomSettings): void;
  /** Trail room, playing: the full drawn line (square indices); the server checks it. */
  sendLine(line: readonly number[]): void;
  /** Seat 1 in the waiting room: start the game (the server ignores it from anyone else). */
  start(): void;
  playAgain(): void;
  /** Leave for good (the others get a `left` event; the creator's leave in the waiting room
   *  cancels the room for everyone), then stop. */
  leave(): void;
  /** Stop without leaving (e.g. the screen unmounts); the others get an `away` event. */
  close(): void;
  /** Clock/latency sample. */
  ping(): void;
  subscribe(listener: (e: RoomClientEvent) => void): () => void;
  readonly state: RoomSnapshot | null;
  readonly status: ConnectionStatus;
  /**
   * Server clock minus this device's clock (ms), from the best sample so far: a `pong`
   * (offset = server now + rtt/2 - receive time, lowest round trip wins) or, before any pong, the
   * `now` of a state message. null before the first message from the server.
   */
  readonly serverOffset: number | null;
  /** The server's clock now (this device's clock + serverOffset; the device clock before any). */
  serverNow(): number;
};

const OPEN = 1;
const CONNECTING = 0;

const REASON_BY_CLOSE: Record<number, EndReason> = {
  [CLOSE.replaced]: 'replaced',
  [CLOSE.closed]: 'expired',
  [CLOSE.full]: 'full',
  [CLOSE.version]: 'version',
  [CLOSE.noGame]: 'no-game',
  [CLOSE.left]: 'left',
  [CLOSE.slowDown]: 'slow-down',
  [CLOSE.bad]: 'bad',
  [CLOSE.cancelled]: 'cancelled',
};

export const browserSocket: SocketFactory = (url) => new WebSocket(url) as unknown as SocketLike;

/** visibilitychange (visible) and online, when running in a browser. */
export const browserPage: PageHooks | null =
  typeof document === 'undefined'
    ? null
    : {
        onWake(fn) {
          const vis = () => {
            if (document.visibilityState === 'visible') fn();
          };
          document.addEventListener('visibilitychange', vis);
          window.addEventListener('online', fn);
          return () => {
            document.removeEventListener('visibilitychange', vis);
            window.removeEventListener('online', fn);
          };
        },
      };

export function createRoomClient(opts: RoomClientOptions): RoomClient {
  const open = opts.socket ?? browserSocket;
  const now = opts.now ?? (() => Date.now());
  const page = opts.page === undefined ? browserPage : opts.page;
  const listeners = new Set<(e: RoomClientEvent) => void>();
  let params: ConnectParams | null = null;
  let ws: SocketLike | null = null;
  let state: RoomSnapshot | null = null;
  let status: ConnectionStatus = 'connecting';
  let attempts = 0;
  /** Attempts in a row that closed before they opened. */
  let failedOpens = 0;
  /** A socket of this room opened at least once (since `create`/`join`). */
  let everOpened = false;
  let lastAlive = 0;
  /** Counts every message heard (the wake check compares it; time alone can tie within 1 ms). */
  let heard = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let connectTimer: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let unwake: (() => void) | undefined;
  const pings = new Map<number, number>();
  let pingSeq = 0;
  let offset: number | null = null;
  /**
   * Round trip of the pong behind `offset` on THIS socket (Infinity = no pong on it yet; reset
   * when a socket opens, review #3: a clock that jumped is corrected by the new socket's pong).
   */
  let offsetRtt = Infinity;
  /** `offset` comes from a pong (a state message's `now` no longer replaces it). */
  let offsetFromPong = false;
  /** This socket already asked for a clock sample (trail rooms ping once per socket). */
  let clockAsked = false;

  const emit = (e: RoomClientEvent) => {
    for (const fn of listeners) fn(e);
  };
  const setStatus = (s: ConnectionStatus) => {
    if (status === s) return;
    status = s;
    emit({ type: 'status', status: s });
  };

  function stop() {
    clearTimeout(retryTimer);
    clearTimeout(connectTimer);
    clearInterval(heartbeat);
    heartbeat = undefined;
    unwake?.();
    unwake = undefined;
    const old = ws;
    ws = null;
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close(1000, 'bye');
      } catch {
        // already closed
      }
    }
  }

  function end(reason: EndReason) {
    if (status === 'ended') return;
    stop();
    params = null;
    setStatus('ended');
    emit({ type: 'ended', reason });
  }

  /** No more tries: a create without a state yet, or the server is unreachable for too long. */
  function shouldGiveUp(): boolean {
    if (params?.op === 'create') return true;
    if (!everOpened) return failedOpens >= MAX_FAILED_OPENS;
    return now() - lastAlive >= GIVE_UP_MS;
  }

  function scheduleReconnect() {
    if (!params) return;
    if (shouldGiveUp()) return end('unreachable');
    clearTimeout(retryTimer);
    const delay = Math.min(BACKOFF_MAX_MS, 250 * 2 ** Math.min(attempts, 4));
    attempts++;
    setStatus('reconnecting');
    retryTimer = setTimeout(connect, delay);
  }

  /** Throw the current socket away (it may be silently dead) and connect again. */
  function dropAndReconnect() {
    const old = ws;
    ws = null;
    clearTimeout(connectTimer);
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close(1000, 'reconnect');
      } catch {
        // ignore
      }
    }
    if (!params) return;
    if (shouldGiveUp()) return end('unreachable');
    setStatus('reconnecting');
    clearTimeout(retryTimer);
    connect();
  }

  function onMessage(data: unknown) {
    lastAlive = now();
    heard++;
    if (data === 'hb-ok') return;
    const m = parseServerMessage(data);
    if (m === null) return;
    if (m === 'version') return end('version');
    if ((TERMINAL_MESSAGES as readonly string[]).includes(m.t)) {
      return end(m.t as TerminalReason);
    }
    switch (m.t) {
      case 'state':
        state = m.s;
        if (!offsetFromPong && Number.isFinite(m.now)) offset = m.now - now();
        // Trail rooms race on server time: one clock sample per socket (a reconnect may have
        // a better or a changed route).
        if (m.s.game === 'trail' && !clockAsked) {
          clockAsked = true;
          ping();
        }
        // From now on (re)connect to this room's code with the same tab id.
        // A listed join reconnects as a plain rejoin too (never `from=list` again).
        // The look goes with every reconnect (the server keeps the first one anyway).
        if (params?.op === 'create' || (params?.op === 'join' && params.listed))
          params = { op: 'join', code: m.s.code, tab: opts.tab, look: params.look };
        emit(m.ev ? { type: 'state', state: m.s, ev: m.ev } : { type: 'state', state: m.s });
        return;
      case 'pong': {
        const sent = pings.get(m.c);
        pings.delete(m.c);
        if (sent === undefined) return;
        const t = now();
        const rtt = t - sent;
        if (Number.isFinite(m.now) && rtt <= offsetRtt) {
          offsetRtt = rtt;
          offsetFromPong = true;
          offset = Math.round(m.now + rtt / 2 - t);
        }
        emit({ type: 'pong', rttMs: rtt, serverNow: m.now });
        return;
      }
      case 'again-slow-down':
        emit({ type: 'again-slow-down' });
        return;
    }
  }

  function connect() {
    if (!params) return;
    clearTimeout(retryTimer);
    clearTimeout(connectTimer);
    const sock = open(`${opts.url.replace(/\/$/, '')}/ws?${connectQuery(params)}`);
    ws = sock;
    clockAsked = false;
    let opened = false;
    connectTimer = setTimeout(() => {
      if (ws === sock && sock.readyState === CONNECTING) {
        sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
        try {
          sock.close();
        } catch {
          // ignore
        }
        ws = null;
        failedOpens++;
        scheduleReconnect();
      }
    }, CONNECT_TIMEOUT_MS);
    sock.onopen = () => {
      if (ws !== sock) return;
      clearTimeout(connectTimer);
      attempts = 0;
      opened = true;
      failedOpens = 0;
      everOpened = true;
      lastAlive = now();
      // Review #3: the new socket's first pong replaces the offset (the old one stays until it).
      offsetRtt = Infinity;
      setStatus('open');
    };
    sock.onmessage = (e) => {
      if (ws === sock) onMessage(e.data);
    };
    sock.onerror = () => {
      // onclose follows
    };
    sock.onclose = (e) => {
      if (ws !== sock) return;
      ws = null;
      clearTimeout(connectTimer);
      const reason = REASON_BY_CLOSE[e.code];
      if (reason) return end(reason);
      if (!opened) failedOpens++;
      scheduleReconnect();
    };
  }

  function start(p: ConnectParams) {
    stop();
    params = p;
    state = null;
    offset = null;
    offsetRtt = Infinity;
    offsetFromPong = false;
    pings.clear();
    attempts = 0;
    failedOpens = 0;
    everOpened = false;
    status = 'connecting';
    emit({ type: 'status', status: 'connecting' });
    heartbeat = setInterval(() => {
      if (!ws || ws.readyState !== OPEN) return;
      if (now() - lastAlive > SILENCE_MS) return dropAndReconnect();
      try {
        ws.send('hb');
      } catch {
        // the close handler reconnects
      }
    }, HEARTBEAT_MS);
    unwake = page?.onWake(wake);
    connect();
  }

  /** Page visible again / back online: check the socket quickly instead of waiting 9 s. */
  function wake() {
    if (!params) return;
    const sock = ws;
    if (!sock || sock.readyState !== OPEN) {
      if (!sock) {
        attempts = 0;
        connect();
      }
      return;
    }
    const before = heard;
    try {
      sock.send('hb');
    } catch {
      // ignore
    }
    setTimeout(() => {
      if (ws === sock && heard === before && params) dropAndReconnect();
    }, WAKE_ANSWER_MS);
  }

  const send = (m: ClientMessageBody) => {
    if (ws && ws.readyState === OPEN) ws.send(encode(m));
  };

  function ping() {
    const c = ++pingSeq;
    pings.set(c, now());
    send({ t: 'ping', c });
  }

  return {
    create: (game, settings, isPublic, look) =>
      start({
        op: 'create',
        game,
        // rv-server #2: settings of another game (past the types) = the game's defaults
        settings: settingsOrDefaults(game, settings),
        public: isPublic,
        tab: opts.tab,
        look,
      } as ConnectParams),
    join: (code, o) =>
      start(
        o?.listed
          ? { op: 'join', code, tab: opts.tab, listed: true, look: o.look ?? null }
          : { op: 'join', code, tab: opts.tab, look: o?.look ?? null },
      ),
    flip: (i) => send({ t: 'flip', i }),
    setSettings: (settings) => send({ t: 'settings', settings }),
    sendLine: (line) => send({ t: 'line', line: [...line] }),
    start: () => send({ t: 'start' }),
    playAgain: () => send({ t: 'again' }),
    leave() {
      send({ t: 'leave' });
      end('left');
    },
    close: () => end('left'),
    ping,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get state() {
      return state;
    },
    get status() {
      return status;
    },
    get serverOffset() {
      return offset;
    },
    serverNow: () => now() + (offset ?? 0),
  };
}
