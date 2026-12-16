// SCRUM-429: the hub's live list of public games (one WebSocket to `/lobby?v=5` on the rooms
// Worker). No UI here: the hub subscribes to a small view { status, games }. The server pushes
// the full list on every change (no polling). Same connect-timeout/wake rules as the room
// connection (roomClient), but tuned for a socket that may stay open for hours (SCRUM-426
// review): a slow heartbeat (30 s, silence 70 s), the socket is closed after the page has been
// hidden for 30 s and opened again at once when it is visible, no reconnects while hidden, a long
// backoff after a refusal (60 s, then 5 min) and jitter on every reconnect delay. It never gives
// up while the hub is open; only `version` and `bad` stop it for good.
import { CLOSE, lobbyQuery, parseLobbyMessage, type LobbyGame } from '../../shared/roomsProtocol';
import {
  browserPage,
  browserSocket,
  CONNECT_TIMEOUT_MS,
  WAKE_ANSWER_MS,
  type PageHooks,
  type SocketFactory,
  type SocketLike,
} from './roomClient';

/** Reconnect backoff cap for the lobby after a normal drop (250 ms doubling up to this). */
export const LOBBY_BACKOFF_MAX_MS = 10_000;
/** A dropped lobby socket that is not back with a list within this shows `unavailable`. */
export const LOBBY_HEAL_MS = 5000;
/** Lobby heartbeat (the list itself is pushed by the server; this only finds dead sockets). */
export const LOBBY_HEARTBEAT_MS = 30_000;
/** Nothing heard for this long: the socket is silently dead, reconnect. */
export const LOBBY_SILENCE_MS = 70_000;
/** The page has been hidden this long: close the socket (it costs requests while nobody looks). */
export const LOBBY_HIDDEN_CLOSE_MS = 30_000;
/** First wait after a refusal (`slow-down`, or the server refused the connection). */
export const LOBBY_REFUSED_BACKOFF_MS = 60_000;
/** Every later wait after a refusal (cap). */
export const LOBBY_REFUSED_BACKOFF_MAX_MS = 5 * 60_000;
/**
 * Browsers report an HTTP refusal (403/404/500) and "no network" the same way: closed before it
 * opened. This many such attempts in a row count as a refusal (a single one is often only a
 * network blip or a deploy); `slow-down` is a refusal at once.
 */
export const LOBBY_REFUSED_AFTER_FAILED_OPENS = 3;

/** Jitter on every reconnect delay: a random wait between half and all of `ms`. */
export const lobbyJitter = (ms: number, random: () => number = Math.random) =>
  Math.round(ms * (0.5 + random() / 2));

/**
 * `connecting` until the first list; `open` with each list; `unavailable` when the list cannot
 * be shown (not open in time, a drop not healed in ~5 s, refused, `version`/`bad`). While
 * `unavailable`, `games` is empty. It goes back to `open` with the next list. After a hidden
 * close the status is `connecting` again (the next list makes it `open`).
 */
export type LobbyStatus = 'connecting' | 'open' | 'unavailable';
export type LobbyView = Readonly<{ status: LobbyStatus; games: readonly LobbyGame[] }>;
export type LobbyClient = {
  readonly view: LobbyView;
  subscribe(listener: (view: LobbyView) => void): () => void;
  /** Stop for good (hub unmounts). */
  close(): void;
};

/** roomClient's page hooks plus "page hidden" (the lobby closes its socket while hidden). */
export type LobbyPageHooks = PageHooks & {
  /** Called when the page becomes hidden. */
  onHide?(fn: () => void): () => void;
  /** true while the page is hidden. */
  hidden?(): boolean;
};

/** visibilitychange (visible/hidden) and online, when running in a browser. */
export const browserLobbyPage: LobbyPageHooks | null =
  browserPage === null
    ? null
    : {
        onWake: browserPage.onWake,
        onHide(fn) {
          const vis = () => {
            if (document.visibilityState === 'hidden') fn();
          };
          document.addEventListener('visibilitychange', vis);
          return () => document.removeEventListener('visibilitychange', vis);
        },
        hidden: () => document.visibilityState === 'hidden',
      };

const OPEN = 1;
const EMPTY: readonly LobbyGame[] = [];

/** Same rows (protocol 6: a row is pexeso or trail; compare its exact encoded keys). */
const rowKey = (g: LobbyGame) =>
  g.game === 'pexeso'
    ? `${g.code}:p:${g.size}:${g.set}:${g.players}`
    : `${g.code}:t:${g.level}:${g.players}`;
const sameGames = (a: readonly LobbyGame[], b: readonly LobbyGame[]) =>
  a.length === b.length && a.every((g, i) => rowKey(g) === rowKey(b[i]));

export function createLobbyClient(
  opts: Readonly<{ baseUrl: string; socket?: SocketFactory; page?: LobbyPageHooks | null }>,
): LobbyClient {
  const open = opts.socket ?? browserSocket;
  const page = opts.page === undefined ? browserLobbyPage : opts.page;
  const isHidden = () => page?.hidden?.() === true;
  const url = `${opts.baseUrl.replace(/\/$/, '')}/lobby?${lobbyQuery()}`;
  const listeners = new Set<(view: LobbyView) => void>();
  let view: LobbyView = { status: 'connecting', games: EMPTY };
  let ws: SocketLike | null = null;
  /** false after close(), `version` or `bad`: no more sockets. */
  let running = true;
  /** Normal drops in a row (250 ms doubling backoff). */
  let attempts = 0;
  /** Refusals in a row (60 s, then 5 min); 0 = the last failure was not a refusal. */
  let refusals = 0;
  /** Attempts in a row that closed before they opened. */
  let failedOpens = 0;
  let lastAlive = 0;
  let heard = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let connectTimer: ReturnType<typeof setTimeout> | undefined;
  /** Shows `unavailable` when no list arrived in time (first connect or after a drop). */
  let unavailableTimer: ReturnType<typeof setTimeout> | undefined;
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;
  let hiddenTimer: ReturnType<typeof setTimeout> | undefined;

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
    clearTimeout(hiddenTimer);
    retryTimer = unavailableTimer = hiddenTimer = undefined;
    clearInterval(heartbeat);
    unwake?.();
    unhide?.();
    const old = ws;
    ws = null;
    drop(old, 'bye');
  }

  /** The retry timer fired: connect now, or (hidden) leave it to the next wake. */
  function retry() {
    retryTimer = undefined;
    if (!running || isHidden()) return;
    connect();
  }

  /** Wait before the next attempt: long after a refusal, short after a normal drop. Jittered. */
  function scheduleReconnect(refused: boolean) {
    if (!running) return;
    clearTimeout(retryTimer);
    let delay: number;
    if (refused) {
      delay = refusals === 0 ? LOBBY_REFUSED_BACKOFF_MS : LOBBY_REFUSED_BACKOFF_MAX_MS;
      refusals++;
    } else {
      refusals = 0;
      delay = Math.min(LOBBY_BACKOFF_MAX_MS, 250 * 2 ** Math.min(attempts, 6));
      attempts++;
    }
    retryTimer = setTimeout(retry, lobbyJitter(delay));
  }

  /** The socket may be silently dead: throw it away and connect again now (not while hidden). */
  function dropAndReconnect() {
    const old = ws;
    ws = null;
    clearTimeout(connectTimer);
    drop(old, 'reconnect');
    if (!running) return;
    armUnavailable(LOBBY_HEAL_MS);
    if (!isHidden()) connect();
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
    attempts = refusals = failedOpens = 0;
    setView({ status: 'open', games: m.games });
  }

  /** A failed attempt (refused or dropped): `unavailable` when it should, then wait. */
  function failed(opened: boolean, slowDown: boolean) {
    if (!opened) failedOpens++;
    const refused =
      slowDown || (!opened && (refusals > 0 || failedOpens >= LOBBY_REFUSED_AFTER_FAILED_OPENS));
    // Refused (HTTP error, `slow-down`, offline) before it opened: say so now, keep trying.
    if (!opened || slowDown) unavailable();
    else armUnavailable(LOBBY_HEAL_MS);
    scheduleReconnect(refused);
  }

  function connect() {
    if (!running) return;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    clearTimeout(connectTimer);
    const sock = open(url);
    ws = sock;
    let opened = false;
    connectTimer = setTimeout(() => {
      if (ws !== sock || opened) return;
      ws = null;
      drop(sock, 'timeout');
      failed(false, false);
    }, CONNECT_TIMEOUT_MS);
    sock.onopen = () => {
      if (ws !== sock) return;
      clearTimeout(connectTimer);
      opened = true;
      failedOpens = 0;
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
      failed(opened, e.code === CLOSE.slowDown);
    };
  }

  /** Hidden for LOBBY_HIDDEN_CLOSE_MS: close the socket; wake() reconnects when visible. */
  function hide() {
    if (!running) return;
    clearTimeout(hiddenTimer);
    hiddenTimer = setTimeout(() => {
      hiddenTimer = undefined;
      if (!running || !isHidden()) return;
      const old = ws;
      ws = null;
      clearTimeout(connectTimer);
      clearTimeout(wakeTimer);
      clearTimeout(unavailableTimer);
      unavailableTimer = undefined;
      drop(old, 'hidden');
      // A running refusal backoff stays (and stays `unavailable`); it never connects while hidden.
      if (refusals === 0) setView({ status: 'connecting', games: EMPTY });
    }, LOBBY_HIDDEN_CLOSE_MS);
  }

  /**
   * Page visible again / back online: with no socket, connect at once (unless a refusal backoff
   * still runs: wake never shortens it); with an open socket, check it quickly with `hb`.
   * Nothing while hidden (`online` can fire in a hidden tab).
   */
  function wake() {
    if (!running || isHidden()) return;
    clearTimeout(hiddenTimer);
    hiddenTimer = undefined;
    const sock = ws;
    if (!sock) {
      if (retryTimer !== undefined && refusals > 0) return;
      attempts = 0;
      if (view.status === 'connecting') armUnavailable(CONNECT_TIMEOUT_MS);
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
    if (Date.now() - lastAlive > LOBBY_SILENCE_MS) return dropAndReconnect();
    try {
      ws.send('hb');
    } catch {
      // the close handler reconnects
    }
  }, LOBBY_HEARTBEAT_MS);
  const unwake: (() => void) | undefined = page?.onWake(wake);
  const unhide: (() => void) | undefined = page?.onHide?.(hide);
  armUnavailable(CONNECT_TIMEOUT_MS);
  connect();
  if (isHidden()) hide();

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
