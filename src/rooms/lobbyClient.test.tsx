// SCRUM-429: the public games list connection (fake WebSocket, fake time) and the lobby messages.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSE,
  encodeLobby,
  LOBBY_MAX_SHOWN,
  lobbyQuery,
  parseLobbyMessage,
  parseLobbyQuery,
  ROOMS_PROTOCOL_VERSION,
  type LobbyGame,
} from '../../shared/roomsProtocol';
import {
  createLobbyClient,
  LOBBY_BACKOFF_MAX_MS,
  LOBBY_HEAL_MS,
  type LobbyView,
} from './lobbyClient';
import {
  CONNECT_TIMEOUT_MS,
  HEARTBEAT_MS,
  SILENCE_MS,
  WAKE_ANSWER_MS,
  type SocketLike,
} from './roomClient';

const v = ROOMS_PROTOCOL_VERSION;

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  closed: number | undefined;
  onopen: SocketLike['onopen'] = null;
  onmessage: SocketLike['onmessage'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close(code = 1000) {
    this.closed = code;
    this.readyState = 3;
  }
  accept() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(m: unknown) {
    this.onmessage?.({ data: typeof m === 'string' ? m : JSON.stringify(m) });
  }
  list(games: readonly LobbyGame[]) {
    this.receive(encodeLobby(games));
  }
  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const G1: LobbyGame = { code: '3701', size: 10, set: 'classic' };
const G2: LobbyGame = { code: '0042', size: 6, set: 'pokemon' };

function setup(baseUrl = 'wss://rooms.test/') {
  const sockets: FakeSocket[] = [];
  let wake: (() => void) | undefined;
  const views: LobbyView[] = [];
  const client = createLobbyClient({
    baseUrl,
    socket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
    page: {
      onWake(fn) {
        wake = fn;
        return () => (wake = undefined);
      },
    },
  });
  client.subscribe((view) => views.push(view));
  return {
    client,
    sockets,
    views,
    last: () => sockets[sockets.length - 1],
    wake: () => wake?.(),
    hasWake: () => wake !== undefined,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('lobby messages (protocol 4)', () => {
  it('lobby address query is exactly v=4', () => {
    expect(lobbyQuery()).toBe(`v=${v}`);
    expect(parseLobbyQuery(new URLSearchParams(lobbyQuery()))).toBe('ok');
    expect(parseLobbyQuery(new URLSearchParams('v=3'))).toBe('version');
    expect(parseLobbyQuery(new URLSearchParams(''))).toBe('version');
    expect(parseLobbyQuery(new URLSearchParams(`v=${v}&x=1`))).toBe('bad');
    expect(parseLobbyQuery(new URLSearchParams(`v=${v}&v=${v}`))).toBe('bad');
  });

  it('encodes exactly code, size and set in order', () => {
    const extra = { ...G1, created: 5, ip: 'x' } as LobbyGame;
    expect(encodeLobby([extra, G2])).toBe(
      `{"v":${v},"t":"lobby","games":[{"code":"3701","size":10,"set":"classic"},{"code":"0042","size":6,"set":"pokemon"}]}`,
    );
    expect(encodeLobby([])).toBe(`{"v":${v},"t":"lobby","games":[]}`);
  });

  it('parses strictly: exact keys, valid code/size/set, at most 12 games', () => {
    expect(parseLobbyMessage(encodeLobby([G1, G2]))).toEqual({ v, t: 'lobby', games: [G1, G2] });
    const games = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        code: String(i).padStart(4, '0'),
        size: 6,
        set: 'classic',
      }));
    expect(
      parseLobbyMessage(JSON.stringify({ v, t: 'lobby', games: games(LOBBY_MAX_SHOWN) })),
    ).not.toBeNull();
    const junk: unknown[] = [
      { v, t: 'lobby', games: games(LOBBY_MAX_SHOWN + 1) },
      { v, t: 'lobby' },
      { v, t: 'lobby', games: {} },
      { v, t: 'lobby', games: [], n: 1 },
      { v, t: 'state', games: [] },
      { v, t: 'lobby', games: [{ ...G1, ts: 1 }] },
      { v, t: 'lobby', games: [{ code: '3701', size: 10 }] },
      { v, t: 'lobby', games: [{ ...G1, code: '123' }] },
      { v, t: 'lobby', games: [{ ...G1, code: 3701 }] },
      { v, t: 'lobby', games: [{ ...G1, size: 8 }] },
      { v, t: 'lobby', games: [{ ...G1, size: '10' }] },
      { v, t: 'lobby', games: [{ ...G1, set: 'Classic' }] },
      { v, t: 'lobby', games: [G1, G1] },
      { v, t: 'lobby', games: [null] },
      [],
      null,
      42,
    ];
    for (const m of junk)
      expect(parseLobbyMessage(JSON.stringify(m)), JSON.stringify(m)).toBeNull();
    expect(parseLobbyMessage('not json')).toBeNull();
    expect(parseLobbyMessage('hb-ok')).toBeNull();
    expect(parseLobbyMessage(42)).toBeNull();
    expect(parseLobbyMessage(JSON.stringify({ v, t: 'version' }))).toBe('version');
    expect(parseLobbyMessage(JSON.stringify({ v: 3, t: 'lobby', games: [] }))).toBe('version');
  });
});

describe('lobby client', () => {
  it('connects to /lobby?v=4, is connecting until the first list, then open with each list', () => {
    const { client, last, views } = setup();
    expect(last().url).toBe(`wss://rooms.test/lobby?v=${v}`);
    expect(client.view).toEqual({ status: 'connecting', games: [] });
    last().accept();
    expect(client.view.status).toBe('connecting');
    last().list([G1]);
    expect(client.view).toEqual({ status: 'open', games: [G1] });
    last().list([G1, G2]);
    last().list([G1, G2]); // nothing changed: no new view
    last().list([G2]);
    expect(views).toEqual([
      { status: 'open', games: [G1] },
      { status: 'open', games: [G1, G2] },
      { status: 'open', games: [G2] },
    ]);
  });

  it('ignores junk messages', () => {
    const { client, last, views } = setup();
    last().accept();
    last().list([G1]);
    last().receive('junk');
    last().receive({ v, t: 'lobby', games: [{ ...G1, extra: 1 }] });
    last().receive({ v, t: 'state' });
    expect(client.view).toEqual({ status: 'open', games: [G1] });
    expect(views).toHaveLength(1);
  });

  it('is unavailable when no list within the connect timeout, and keeps trying', () => {
    const { client, sockets, last } = setup();
    vi.advanceTimersByTime(CONNECT_TIMEOUT_MS - 1);
    expect(client.view.status).toBe('connecting');
    vi.advanceTimersByTime(1);
    expect(client.view).toEqual({ status: 'unavailable', games: [] });
    expect(sockets[0].readyState).toBe(3);
    vi.advanceTimersByTime(250);
    expect(sockets).toHaveLength(2);
    last().accept();
    last().list([G2]);
    expect(client.view).toEqual({ status: 'open', games: [G2] });
  });

  it('open but no list in time is unavailable too', () => {
    const { client, last } = setup();
    last().accept();
    vi.advanceTimersByTime(CONNECT_TIMEOUT_MS);
    expect(client.view.status).toBe('unavailable');
    last().list([]);
    expect(client.view).toEqual({ status: 'open', games: [] });
  });

  it('refused before it opened (HTTP error) = unavailable at once; retries back off up to 10 s', () => {
    const { client, sockets, last } = setup();
    const gaps: number[] = [];
    for (let k = 0; k < 9; k++) {
      last().drop(1006);
      expect(client.view).toEqual({ status: 'unavailable', games: [] });
      const n = sockets.length;
      let waited = 0;
      while (sockets.length === n) {
        vi.advanceTimersByTime(50);
        waited += 50;
      }
      gaps.push(waited);
    }
    expect(gaps).toEqual([250, 500, 1000, 2000, 4000, 8000, 10_000, 10_000, 10_000]);
    expect(LOBBY_BACKOFF_MAX_MS).toBe(10_000);
    last().accept();
    last().list([G1]);
    expect(client.view).toEqual({ status: 'open', games: [G1] });
    last().drop(1006); // success reset the backoff
    vi.advanceTimersByTime(250);
    expect(sockets).toHaveLength(11);
  });

  it('a drop healed within ~5 s stays open; not healed = unavailable with no games', () => {
    const { client, sockets, last, views } = setup();
    last().accept();
    last().list([G1]);
    last().drop(1006);
    vi.advanceTimersByTime(250);
    expect(sockets).toHaveLength(2);
    last().accept();
    last().list([G1, G2]);
    expect(views.map((x) => x.status)).toEqual(['open', 'open']);
    // a second drop that is not healed
    last().drop(1001);
    expect(client.view.status).toBe('open');
    vi.advanceTimersByTime(250);
    last().accept(); // opens but no list
    vi.advanceTimersByTime(LOBBY_HEAL_MS - 250 - 1);
    expect(client.view.status).toBe('open');
    vi.advanceTimersByTime(1);
    expect(client.view).toEqual({ status: 'unavailable', games: [] });
    last().list([G2]);
    expect(client.view).toEqual({ status: 'open', games: [G2] });
  });

  it('slow-down close = unavailable, keeps retrying', () => {
    const { client, sockets, last } = setup();
    last().accept();
    last().drop(CLOSE.slowDown);
    expect(client.view.status).toBe('unavailable');
    vi.advanceTimersByTime(250);
    expect(sockets).toHaveLength(2);
  });

  it.each([
    ['version message', (s: FakeSocket) => s.receive({ v, t: 'version' })],
    ['other version', (s: FakeSocket) => s.receive({ v: v + 1, t: 'lobby', games: [] })],
    ['version close', (s: FakeSocket) => s.drop(CLOSE.version)],
    ['bad close', (s: FakeSocket) => s.drop(CLOSE.bad)],
  ])('%s: unavailable for good (no retry, no heartbeat)', (_name, act) => {
    const { client, sockets, last, hasWake, wake } = setup();
    last().accept();
    last().list([G1]);
    act(last());
    expect(client.view).toEqual({ status: 'unavailable', games: [] });
    wake();
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].sent).toEqual([]);
    expect(hasWake()).toBe(false);
  });

  it('heartbeat every 4 s; 9 s of silence drops and reconnects', () => {
    const { sockets, last } = setup();
    const first = last();
    first.accept();
    first.list([]);
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(first.sent).toEqual(['hb']);
    first.receive('hb-ok');
    vi.advanceTimersByTime(HEARTBEAT_MS * 2);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(SILENCE_MS - HEARTBEAT_MS * 2 + HEARTBEAT_MS);
    expect(sockets).toHaveLength(2);
    expect(first.closed).toBe(1000);
  });

  it('wake: hb and reconnect when there is no answer in 2.5 s; reconnects at once with no socket', () => {
    const { sockets, last, wake } = setup();
    last().accept();
    last().list([]);
    wake();
    expect(last().sent).toEqual(['hb']);
    last().receive('hb-ok');
    vi.advanceTimersByTime(WAKE_ANSWER_MS);
    expect(sockets).toHaveLength(1);
    wake();
    vi.advanceTimersByTime(WAKE_ANSWER_MS);
    expect(sockets).toHaveLength(2);
    last().drop(1006); // waiting for the backoff
    expect(sockets).toHaveLength(2);
    wake();
    expect(sockets).toHaveLength(3);
  });

  it('close() stops for good: socket closed, no retry, no more views', () => {
    const { client, sockets, last, views, hasWake } = setup();
    last().accept();
    last().list([G1]);
    client.close();
    expect(sockets[0].closed).toBe(1000);
    expect(hasWake()).toBe(false);
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].sent).toEqual([]);
    expect(views).toHaveLength(1);
  });

  it('StrictMode-style create/close/create leaks no socket and no timer', () => {
    const sockets: FakeSocket[] = [];
    const socket = (url: string) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    };
    const a = createLobbyClient({ baseUrl: 'wss://rooms.test', socket, page: null });
    a.close();
    const b = createLobbyClient({ baseUrl: 'wss://rooms.test', socket, page: null });
    vi.advanceTimersByTime(1000);
    expect(sockets[0].closed).toBe(1000);
    // only b keeps reconnecting (a never makes another socket)
    expect(sockets.slice(1).every((s) => s.url === `wss://rooms.test/lobby?v=${v}`)).toBe(true);
    const open = sockets.filter((s) => s.closed === undefined && s.readyState !== 3);
    expect(open).toHaveLength(1);
    b.close();
    const n = sockets.length;
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(n);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('unsubscribe stops one listener', () => {
    const { client, last } = setup();
    const seen: LobbyView[] = [];
    const off = client.subscribe((x) => seen.push(x));
    last().accept();
    last().list([G1]);
    off();
    last().list([G2]);
    expect(seen).toEqual([{ status: 'open', games: [G1] }]);
  });
});
