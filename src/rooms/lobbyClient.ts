// SCRUM-429: the hub's live list of public games (one WebSocket to `/lobby?v=4` on the rooms
// Worker). No UI here: the hub subscribes to a small view { status, games }. The server pushes
// the full list on every change (no polling). Same heartbeat/silence/wake/connect-timeout rules
// as the room connection (roomClient), but it never gives up while the hub is open: backoff
// 250 ms doubling, capped at 10 s. Only `version` and `bad` stop it for good.
import { CLOSE, lobbyQuery, parseLobbyMessage, type LobbyGame } from '../../shared/roomsProtocol';
import {
  browserPage,
  browserSocket,
  CONNECT_TIMEOUT_MS,
  HEARTBEAT_MS,
  SILENCE_MS,
  WAKE_ANSWER_MS,
  type PageHooks,
  type SocketFactory,
  type SocketLike,
} from './roomClient';

/** Reconnect backoff cap for the lobby (the list is not urgent; a hub may stay open long). */
export const LOBBY_BACKOFF_MAX_MS = 10_000;
/** A dropped lobby socket that is not back with a list within this shows `unavailable`. */
export const LOBBY_HEAL_MS = 5000;

/**
 * `connecting` until the first list; `open` with each list; `unavailable` when the list cannot
 * be shown (not open in time, a drop not healed in ~5 s, refused, `version`/`bad`). While
 * `unavailable`, `games` is empty. It goes back to `open` with the next list.
 */
export type LobbyStatus = 'connecting' | 'open' | 'unavailable';
export type LobbyView = Readonly<{ status: LobbyStatus; games: readonly LobbyGame[] }>;
export type LobbyClient = {
  readonly view: LobbyView;
  subscribe(listener: (view: LobbyView) => void): () => void;
  /** Stop for good (hub unmounts). */
  close(): void;
};

const OPEN = 1;
const EMPTY: readonly LobbyGame[] = [];

const sameGames = (a: readonly LobbyGame[], b: readonly LobbyGame[]) =>
  a.length === b.length &&
  a.every((g, i) => g.code === b[i].code && g.size === b[i].size && g.set === b[i].set);

export function createLobbyClient(
  opts: Readonly<{ baseUrl: string; socket?: SocketFactory; page?: PageHooks | null }>,
): LobbyClient {
  const open = opts.socket ?? browserSocket;
  const page = opts.page === undefined ? browserPage : opts.page;
  const url = `${opts.baseUrl.replace(/\/$/, '')}/lobby?${lobbyQuery()}`;
  const listeners = new Set<(view: LobbyView) => void>();
  let view: LobbyView = { status: 'connecting', games: EMPTY };
  let ws: SocketLike | null = null;
  /** false after close(), `version` or `bad`: no more sockets. */
  let running = true;
  let attempts = 0;
  let lastAlive = 0;
  let heard = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let connectTimer: ReturnType<typeof setTimeout> | undefined;
  /** Shows `unavailable` when no list arrived in time (first connect or after a drop). */
  let unavailableTimer: ReturnType<typeof setTimeout> | undefined;
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;

  const setView = (next: LobbyView) => {
    if (next.status === view.status && sameGames(next.games, view.games)) return;
    view = next;
    for (const fn of listeners) fn(view);
  };
  const unavailable = () => {
    clearTimeout(unavailableTimer);
    unavailableTimer = undefined;
    setView({ status: 'unavailable', games: EMPTY });
  };
  /** Start the "not back in time" clock unless it already runs or we already show unavailable. */
  const armUnavailable = (ms: number) => {
    if (unavailableTimer !== undefined || view.status === 'unavailable') return;
    unavailableTimer = setTimeout(unavailable, ms);
  };

  function drop(sock: SocketLike | null, reason: string) {
    if (!sock) return;
    sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
    try {
      sock.close(1000, reason);
    } catch {
      // already closed
    }
  }

  function stop() {
    running = false;
    clearTimeout(retryTimer);
    clearTimeout(connectTimer);
    clearTimeout(unavailableTimer);
    clearTimeout(wakeTimer);
    unavailableTimer = undefined;
    clearInterval(heartbeat);
    unwake?.();
    const old = ws;
    ws = null;
    drop(old, 'bye');
  }

  function scheduleReconnect() {
    if (!running) return;
    clearTimeout(retryTimer);
    const delay = Math.min(LOBBY_BACKOFF_MAX_MS, 250 * 2 ** Math.min(attempts, 6));
    attempts++;
    retryTimer = setTimeout(connect, delay);
  }

  /** The socket may be silently dead: throw it away and connect again now. */
  function dropAndReconnect() {
    const old = ws;
    ws = null;
    clearTimeout(connectTimer);
    drop(old, 'reconnect');
    if (!running) return;
    armUnavailable(LOBBY_HEAL_MS);
    connect();
  }

  function onMessage(data: unknown) {
    lastAlive = Date.now();
    heard++;
    if (data === 'hb-ok') return;
    const m = parseLobbyMessage(data);
    if (m === null) return; // junk: ignored
    if (m === 'version') {
      stop();
      return unavailable();
    }
    clearTimeout(unavailableTimer);
    unavailableTimer = undefined;
    attempts = 0;
    setView({ status: 'open', games: m.games });
  }

  function connect() {
    if (!running) return;
    clearTimeout(retryTimer);
    clearTimeout(connectTimer);
    const sock = open(url);
    ws = sock;
    let opened = false;
    connectTimer = setTimeout(() => {
      if (ws !== sock || opened) return;
      ws = null;
      drop(sock, 'timeout');
      unavailable();
      scheduleReconnect();
    }, CONNECT_TIMEOUT_MS);
    sock.onopen = () => {
      if (ws !== sock) return;
      clearTimeout(connectTimer);
      opened = true;
      lastAlive = Date.now();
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
      if (e.code === CLOSE.version || e.code === CLOSE.bad) {
        stop();
        return unavailable();
      }
      // Refused (HTTP error, `slow-down`, offline) before it opened: say so now, keep trying.
      if (!opened || e.code === CLOSE.slowDown) unavailable();
      else armUnavailable(LOBBY_HEAL_MS);
      scheduleReconnect();
    };
  }

  /** Page visible again / back online: check the socket quickly instead of waiting 9 s. */
  function wake() {
    if (!running) return;
    const sock = ws;
    if (!sock) {
      attempts = 0;
      connect();
      return;
    }
    if (sock.readyState !== OPEN) return;
    const before = heard;
    try {
      sock.send('hb');
    } catch {
      // ignore
    }
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(() => {
      if (ws === sock && heard === before && running) dropAndReconnect();
    }, WAKE_ANSWER_MS);
  }

  const heartbeat = setInterval(() => {
    if (!ws || ws.readyState !== OPEN) return;
    if (Date.now() - lastAlive > SILENCE_MS) return dropAndReconnect();
    try {
      ws.send('hb');
    } catch {
      // the close handler reconnects
    }
  }, HEARTBEAT_MS);
  const unwake: (() => void) | undefined = page?.onWake(wake);
  armUnavailable(CONNECT_TIMEOUT_MS);
  connect();

  return {
    get view() {
      return view;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    close() {
      stop();
      listeners.clear();
    },
  };
}
