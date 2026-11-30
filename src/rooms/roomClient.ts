// SCRUM-368: the app's connection to a 2-player Pexeso room on the `bearmatics-rooms` Worker.
// No UI here: screens subscribe to typed events. Reconnect rules proven in the SCRUM-338 spike:
// heartbeat every 4 s ("hb" -> "hb-ok"), nothing heard for 9 s -> drop and reconnect; when the
// page becomes visible or the device comes online, send a heartbeat and reconnect if no answer
// in 2.5 s; 5 s connect timeout; reconnect backoff 250 ms doubling, capped at 2 s. A reconnect
// uses the same tab id, so the server gives back the same seat and a full snapshot.
import {
  CLOSE,
  connectQuery,
  encode,
  parseServerMessage,
  TERMINAL_MESSAGES,
  type ClientMessageBody,
  type ConnectParams,
  type RoomEvent,
  type RoomSize,
  type RoomSnapshot,
  type TerminalReason,
} from '../../shared/roomsProtocol';

export const HEARTBEAT_MS = 4000;
export const SILENCE_MS = 9000;
export const WAKE_ANSWER_MS = 2500;
export const CONNECT_TIMEOUT_MS = 5000;
export const BACKOFF_MAX_MS = 2000;

/** Why the room connection stopped for good (the client does not reconnect after these). */
export type EndReason =
  | TerminalReason
  /** This tab sent `leave` (or `close()` was called). */
  | 'left'
  /** Another tab with the same tab id took the seat. */
  | 'replaced';

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'ended';

export type RoomClientEvent =
  | Readonly<{ type: 'state'; state: RoomSnapshot; ev?: RoomEvent }>
  | Readonly<{ type: 'friend'; status: 'away' | 'back' | 'left' }>
  | Readonly<{ type: 'status'; status: ConnectionStatus }>
  /** Terminal: `version` = this app is older/newer than the rooms server ("can't connect"). */
  | Readonly<{ type: 'ended'; reason: EndReason }>
  /** Answer to `ping()`: round trip in ms and the server clock. */
  | Readonly<{ type: 'pong'; rttMs: number; serverNow: number }>;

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
  /** Start a new room with 6/10/15 pictures; the code arrives in the first `state`. */
  create(size: RoomSize): void;
  /** Join a friend's room (or come back to one's own seat after a reload). */
  join(code: string): void;
  flip(index: number): void;
  playAgain(): void;
  /** Leave for good (the friend gets friend-left), then stop. */
  leave(): void;
  /** Stop without leaving (e.g. the screen unmounts); the server reports friend-away. */
  close(): void;
  /** Clock/latency sample. */
  ping(): void;
  subscribe(listener: (e: RoomClientEvent) => void): () => void;
  readonly state: RoomSnapshot | null;
  readonly status: ConnectionStatus;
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
};

const browserSocket: SocketFactory = (url) => new WebSocket(url) as unknown as SocketLike;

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
  let lastAlive = 0;
  /** Counts every message heard (the wake check compares it; time alone can tie within 1 ms). */
  let heard = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let connectTimer: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let unwake: (() => void) | undefined;
  const pings = new Map<number, number>();
  let pingSeq = 0;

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

  function scheduleReconnect() {
    if (!params) return;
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
        // From now on (re)connect to this room's code with the same tab id.
        if (params?.op === 'create') params = { op: 'join', code: m.s.code, tab: opts.tab };
        emit(m.ev ? { type: 'state', state: m.s, ev: m.ev } : { type: 'state', state: m.s });
        return;
      case 'friend-away':
        return emit({ type: 'friend', status: 'away' });
      case 'friend-back':
        return emit({ type: 'friend', status: 'back' });
      case 'friend-left':
        return emit({ type: 'friend', status: 'left' });
      case 'pong': {
        const sent = pings.get(m.c);
        pings.delete(m.c);
        if (sent !== undefined) emit({ type: 'pong', rttMs: now() - sent, serverNow: m.now });
        return;
      }
    }
  }

  function connect() {
    if (!params) return;
    clearTimeout(retryTimer);
    clearTimeout(connectTimer);
    const sock = open(`${opts.url.replace(/\/$/, '')}/ws?${connectQuery(params)}`);
    ws = sock;
    connectTimer = setTimeout(() => {
      if (ws === sock && sock.readyState === CONNECTING) {
        sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
        try {
          sock.close();
        } catch {
          // ignore
        }
        ws = null;
        scheduleReconnect();
      }
    }, CONNECT_TIMEOUT_MS);
    sock.onopen = () => {
      if (ws !== sock) return;
      clearTimeout(connectTimer);
      attempts = 0;
      lastAlive = now();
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
      if (reason) end(reason);
      else scheduleReconnect();
    };
  }

  function start(p: ConnectParams) {
    stop();
    params = p;
    state = null;
    attempts = 0;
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

  return {
    create: (size) => start({ op: 'create', size, tab: opts.tab }),
    join: (code) => start({ op: 'join', code, tab: opts.tab }),
    flip: (i) => send({ t: 'flip', i }),
    playAgain: () => send({ t: 'again' }),
    leave() {
      send({ t: 'leave' });
      end('left');
    },
    close: () => end('left'),
    ping() {
      const c = ++pingSeq;
      pings.set(c, now());
      send({ t: 'ping', c });
    },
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
  };
}
