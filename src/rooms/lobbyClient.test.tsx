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
  LOBBY_HEARTBEAT_MS,
  LOBBY_HIDDEN_CLOSE_MS,
  LOBBY_REFUSED_AFTER_FAILED_OPENS,
  LOBBY_REFUSED_BACKOFF_MAX_MS,
  LOBBY_REFUSED_BACKOFF_MS,
  LOBBY_SILENCE_MS,
  lobbyJitter,
  type LobbyView,
} from './lobbyClient';
import {
  CONNECT_TIMEOUT_MS,
  HEARTBEAT_MS,
  SILENCE_MS,
  WAKE_ANSWER_MS,
  type SocketLike,
} from './roomClient';

/** Math.random value that makes the jitter wait the full delay (0.5 + r/2 rounds to 1). */
const FULL = 0.999999;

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

const G1: LobbyGame = {
  code: '3701',
  game: 'pexeso',
  settings: { size: 10, set: 'classic' },
  players: 1,
};
const G2: LobbyGame = {
  code: '0042',
  game: 'pexeso',
  settings: { size: 6, set: 'pokemon' },
  players: 3,
};
const T1: LobbyGame = { code: '5555', game: 'trail', settings: { level: 11 }, players: 2 };

function setup(baseUrl = 'wss://rooms.test/', startHidden = false) {
  const sockets: FakeSocket[] = [];
  let wake: (() => void) | undefined;
  let hide: (() => void) | undefined;
  let hidden = startHidden;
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
      onHide(fn) {
        hide = fn;
        return () => (hide = undefined);
      },
      hidden: () => hidden,
    },
  });
  client.subscribe((view) => views.push(view));
  return {
    client,
    sockets,
    views,
    last: () => sockets[sockets.length - 1],
    /** `online` (the page may still be hidden). */
    wake: () => wake?.(),
    hasWake: () => wake !== undefined,
    hasHide: () => hide !== undefined,
    /** The page becomes hidden (visibilitychange). */
    hidePage: () => {
      hidden = true;
      hide?.();
    },
    /** The page becomes visible (visibilitychange). */
    showPage: () => {
      hidden = false;
      wake?.();
    },
  };
}

/** Waits until a new socket is made (50 ms steps, at most `max` ms); returns the wait. */
function waitForSocket(sockets: FakeSocket[], max = 400_000) {
  const n = sockets.length;
  let waited = 0;
  while (sockets.length === n && waited < max) {
    vi.advanceTimersByTime(50);
    waited += 50;
  }
  return waited;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(FULL);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('lobby messages (protocol 5)', () => {
  it('lobby address query is exactly v=5', () => {
    expect(lobbyQuery()).toBe(`v=${v}`);
    expect(parseLobbyQuery(new URLSearchParams(lobbyQuery()))).toBe('ok');
    expect(parseLobbyQuery(new URLSearchParams('v=3'))).toBe('version');
    expect(parseLobbyQuery(new URLSearchParams('v=4'))).toBe('version');
    expect(parseLobbyQuery(new URLSearchParams(''))).toBe('version');
    expect(parseLobbyQuery(new URLSearchParams(`v=${v}&x=1`))).toBe('bad');
    expect(parseLobbyQuery(new URLSearchParams(`v=${v}&v=${v}`))).toBe('bad');
  });

  it('protocol 7: encodes exactly code, game, settings (the game keys in order) and players', () => {
    const extra = {
      ...G1,
      created: 5,
      ip: 'x',
      tab: 'abcdefghijkl',
      level: 9,
      settings: { set: 'classic', size: 10, level: 9 },
    } as LobbyGame;
    const extraT = {
      ...T1,
      size: 6,
      set: 'classic',
      tab: 'abcdefghijkl',
      settings: { level: 11, size: 6 },
    } as LobbyGame;
    expect(encodeLobby([extra, G2, extraT])).toBe(
      `{"v":${v},"t":"lobby","games":[{"code":"3701","game":"pexeso","settings":{"size":10,"set":"classic"},"players":1},{"code":"0042","game":"pexeso","settings":{"size":6,"set":"pokemon"},"players":3},{"code":"5555","game":"trail","settings":{"level":11},"players":2}]}`,
    );
    expect(encodeLobby([])).toBe(`{"v":${v},"t":"lobby","games":[]}`);
  });

  it('parses strictly: exact keys, valid code/game/settings, at most 12 games', () => {
    expect(parseLobbyMessage(encodeLobby([G1, T1, G2]))).toEqual({
      v,
      t: 'lobby',
      games: [G1, T1, G2],
    });
    const games = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        code: String(i).padStart(4, '0'),
        game: 'pexeso',
        settings: { size: 6, set: 'classic' },
        players: 2,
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
      { v, t: 'lobby', games: [{ code: '3701', size: 10, set: 'classic' }] },
      { v, t: 'lobby', games: [{ ...G1, players: 0 }] },
      { v, t: 'lobby', games: [{ ...G1, players: 4 }] },
      { v, t: 'lobby', games: [{ ...G1, players: 1.5 }] },
      { v, t: 'lobby', games: [{ ...G1, players: '2' }] },
      { v, t: 'lobby', games: [{ ...G1, players: null }] },
      { v, t: 'lobby', games: [{ ...G1, code: '123' }] },
      { v, t: 'lobby', games: [{ ...G1, code: 3701 }] },
      { v, t: 'lobby', games: [{ ...G1, settings: { size: 8, set: 'classic' } }] },
      { v, t: 'lobby', games: [{ ...G1, settings: { size: '10', set: 'classic' } }] },
      { v, t: 'lobby', games: [{ ...G1, settings: { size: 10, set: 'Classic' } }] },
      { v, t: 'lobby', games: [{ ...G1, settings: { size: 10 } }] },
      { v, t: 'lobby', games: [{ ...G1, settings: { size: 10, set: 'classic', level: 9 } }] },
      { v, t: 'lobby', games: [{ ...G1, settings: null }] },
      { v, t: 'lobby', games: [{ ...G1, settings: [10, 'classic'] }] },
      { v, t: 'lobby', games: [G1, G1] },
      { v, t: 'lobby', games: [G1, { ...T1, code: G1.code }] },
      // protocol 6: game is required and decides the settings keys
      { v, t: 'lobby', games: [{ code: '3701', settings: G1.settings, players: 1 }] },
      { v, t: 'lobby', games: [{ ...G1, game: 'trail' }] },
      { v, t: 'lobby', games: [{ ...G1, game: 'chess' }] },
      { v, t: 'lobby', games: [{ ...G1, level: 9 }] },
      { v, t: 'lobby', games: [{ ...T1, game: 'pexeso' }] },
      { v, t: 'lobby', games: [{ ...T1, size: 6 }] },
      { v, t: 'lobby', games: [{ ...T1, settings: { level: 8 } }] },
      { v, t: 'lobby', games: [{ ...T1, settings: { level: 13 } }] },
      { v, t: 'lobby', games: [{ ...T1, settings: { level: '9' } }] },
      { v, t: 'lobby', games: [{ ...T1, settings: { level: 9.5 } }] },
      { v, t: 'lobby', games: [{ ...T1, settings: { level: 9, set: 'classic' } }] },
      { v, t: 'lobby', games: [{ code: '5555', game: 'trail', players: 2 }] },
      // protocol 6 row shapes (top-level size/set/level, no settings)
      {
        v,
        t: 'lobby',
        games: [{ code: '3701', game: 'pexeso', size: 10, set: 'classic', players: 1 }],
      },
      { v, t: 'lobby', games: [{ code: '5555', game: 'trail', level: 11, players: 2 }] },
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
    // a v4 server (rows without players) is another version
    expect(parseLobbyMessage(JSON.stringify({ v: 4, t: 'lobby', games: [] }))).toBe('version');
    // a v5 server (rows without game) is another version
    expect(parseLobbyMessage(JSON.stringify({ v: 5, t: 'lobby', games: [] }))).toBe('version');
    // a v6 server (rows without settings) is another version
    expect(parseLobbyMessage(JSON.stringify({ v: 6, t: 'lobby', games: [] }))).toBe('version');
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

  it('closed before it opened = unavailable at once; 2 short retries, then a refusal: 60 s, 5 min', () => {
    const { client, sockets, last } = setup();
    const gaps: number[] = [];
    for (let k = 0; k < 6; k++) {
      last().drop(1006);
      expect(client.view).toEqual({ status: 'unavailable', games: [] });
      gaps.push(waitForSocket(sockets));
    }
    expect(LOBBY_REFUSED_AFTER_FAILED_OPENS).toBe(3);
    expect(gaps).toEqual([250, 500, 60_000, 300_000, 300_000, 300_000]);
    last().accept();
    last().list([G1]);
    expect(client.view).toEqual({ status: 'open', games: [G1] });
    last().drop(1006); // a list reset every backoff
    expect(waitForSocket(sockets)).toBe(250);
  });

  it('a normal drop after open backs off 250 ms doubling up to 10 s', () => {
    const { sockets, last } = setup();
    const gaps: number[] = [];
    for (let k = 0; k < 9; k++) {
      last().accept(); // opened, then dropped: never a refusal
      last().drop(1006);
      gaps.push(waitForSocket(sockets));
    }
    expect(gaps).toEqual([250, 500, 1000, 2000, 4000, 8000, 10_000, 10_000, 10_000]);
    expect(LOBBY_BACKOFF_MAX_MS).toBe(10_000);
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

  it('slow-down close = unavailable, refusal backoff 60 s then 5 min (cap)', () => {
    const { client, sockets, last } = setup();
    last().accept();
    last().drop(CLOSE.slowDown);
    expect(client.view.status).toBe('unavailable');
    expect(LOBBY_REFUSED_BACKOFF_MS).toBe(60_000);
    expect(LOBBY_REFUSED_BACKOFF_MAX_MS).toBe(300_000);
    expect(waitForSocket(sockets)).toBe(60_000);
    last().accept();
    last().drop(CLOSE.slowDown);
    expect(waitForSocket(sockets)).toBe(300_000);
    last().accept();
    last().drop(CLOSE.slowDown);
    expect(waitForSocket(sockets)).toBe(300_000);
  });

  it('wake (visible/online) does not cut a refusal backoff short, but does after a normal drop', () => {
    const { sockets, last, wake } = setup();
    last().accept();
    last().drop(CLOSE.slowDown);
    wake();
    vi.advanceTimersByTime(30_000);
    wake();
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(30_000);
    expect(sockets).toHaveLength(2);
    // a normal drop: wake reconnects at once
    last().accept();
    last().list([]);
    last().drop(1006);
    expect(sockets).toHaveLength(2);
    wake();
    expect(sockets).toHaveLength(3);
  });

  it('jitter: every reconnect waits between half and all of its delay', () => {
    expect(lobbyJitter(1000, () => 0)).toBe(500);
    expect(lobbyJitter(1000, () => 0.5)).toBe(750);
    expect(lobbyJitter(1000, () => FULL)).toBe(1000);
    for (let k = 0; k < 200; k++) {
      const j = lobbyJitter(60_000);
      expect(j).toBeGreaterThanOrEqual(30_000);
      expect(j).toBeLessThanOrEqual(60_000);
    }
    vi.mocked(Math.random).mockReturnValue(0);
    const { sockets, last } = setup();
    last().accept();
    last().drop(1006);
    expect(waitForSocket(sockets)).toBe(150); // 125 ms, in 50 ms steps
    last().accept();
    last().drop(CLOSE.slowDown);
    expect(waitForSocket(sockets)).toBe(30_000);
    last().drop(1006); // not opened: still refused -> 5 min, jittered to 2.5 min
    expect(waitForSocket(sockets)).toBe(150_000);
    vi.mocked(Math.random).mockReturnValue(0.5);
    last().accept();
    last().list([]);
    last().drop(1006);
    expect(waitForSocket(sockets)).toBe(200); // 187.5 ms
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

  it('heartbeat every 30 s; 70 s of silence drops and reconnects (not the room client 4 s / 9 s)', () => {
    expect([LOBBY_HEARTBEAT_MS, LOBBY_SILENCE_MS]).toEqual([30_000, 70_000]);
    expect([HEARTBEAT_MS, SILENCE_MS]).toEqual([4000, 9000]); // roomClient unchanged
    const { sockets, last } = setup();
    const first = last();
    first.accept();
    first.list([]);
    vi.advanceTimersByTime(LOBBY_HEARTBEAT_MS - 1);
    expect(first.sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(first.sent).toEqual(['hb']);
    first.receive('hb-ok'); // heard at 30 s
    vi.advanceTimersByTime(LOBBY_HEARTBEAT_MS * 2); // 60 s and 90 s: 60 s quiet, still fine
    expect(first.sent).toEqual(['hb', 'hb', 'hb']);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(LOBBY_HEARTBEAT_MS); // 120 s: 90 s quiet > 70 s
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

  describe('hidden page', () => {
    it('closes the socket after 30 s hidden, never reconnects while hidden, reconnects at once when visible', () => {
      expect(LOBBY_HIDDEN_CLOSE_MS).toBe(30_000);
      const { client, sockets, last, views, hidePage, showPage, wake } = setup();
      last().accept();
      last().list([G1]);
      hidePage();
      vi.advanceTimersByTime(LOBBY_HIDDEN_CLOSE_MS - 1);
      expect(sockets[0].closed).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(sockets[0].closed).toBe(1000);
      expect(client.view).toEqual({ status: 'connecting', games: [] });
      wake(); // `online` while hidden: nothing
      const sentAtClose = sockets[0].sent.length;
      vi.advanceTimersByTime(60 * 60_000);
      expect(sockets).toHaveLength(1);
      expect(sockets[0].sent).toHaveLength(sentAtClose); // no hb after the close
      expect(client.view.status).toBe('connecting');
      showPage();
      expect(sockets).toHaveLength(2);
      last().accept();
      last().list([G2]);
      expect(views.map((x) => x.status)).toEqual(['open', 'connecting', 'open']);
      expect(client.view).toEqual({ status: 'open', games: [G2] });
    });

    it('visible again within 30 s keeps the socket (only a quick hb check)', () => {
      const { sockets, last, hidePage, showPage } = setup();
      last().accept();
      last().list([G1]);
      hidePage();
      vi.advanceTimersByTime(LOBBY_HIDDEN_CLOSE_MS - 1000);
      showPage();
      expect(last().sent).toEqual(['hb']);
      last().receive('hb-ok');
      vi.advanceTimersByTime(LOBBY_HIDDEN_CLOSE_MS * 2);
      expect(sockets).toHaveLength(1);
      expect(sockets[0].closed).toBeUndefined();
    });

    it('a reconnect that falls due while hidden waits for visible', () => {
      const { client, sockets, last, hidePage, showPage } = setup();
      last().accept();
      last().list([G1]);
      hidePage();
      last().drop(1006);
      vi.advanceTimersByTime(10 * 60_000);
      expect(sockets).toHaveLength(1);
      expect(client.view).toEqual({ status: 'connecting', games: [] });
      showPage();
      expect(sockets).toHaveLength(2);
      expect(client.view.status).toBe('connecting');
      vi.advanceTimersByTime(CONNECT_TIMEOUT_MS); // no list in time: unavailable as usual
      expect(client.view.status).toBe('unavailable');
    });

    it('silence while hidden does not reconnect (throttled timers)', () => {
      const { sockets, last, hidePage, showPage } = setup();
      last().accept();
      last().list([]);
      hidePage();
      vi.advanceTimersByTime(LOBBY_HIDDEN_CLOSE_MS - 1); // socket still open, hb unanswered
      showPage();
      hidePage();
      vi.advanceTimersByTime(LOBBY_HIDDEN_CLOSE_MS);
      expect(sockets).toHaveLength(1);
      vi.advanceTimersByTime(30 * 60_000);
      expect(sockets).toHaveLength(1);
    });

    it('a refusal backoff keeps running through hidden/visible and never connects while hidden', () => {
      const { client, sockets, last, hidePage, showPage } = setup();
      last().accept();
      last().drop(CLOSE.slowDown);
      hidePage();
      vi.advanceTimersByTime(LOBBY_HIDDEN_CLOSE_MS);
      expect(client.view.status).toBe('unavailable');
      showPage(); // 30 s into a 60 s refusal backoff: wake does not shorten it
      expect(sockets).toHaveLength(1);
      hidePage();
      vi.advanceTimersByTime(60_000); // backoff ends while hidden: no attempt
      expect(sockets).toHaveLength(1);
      showPage(); // backoff is over: connect now
      expect(sockets).toHaveLength(2);
    });

    it('starting in a hidden page closes after 30 s too', () => {
      const { sockets, last, showPage } = setup(undefined, true);
      last().accept();
      last().list([]);
      vi.advanceTimersByTime(LOBBY_HIDDEN_CLOSE_MS);
      expect(sockets[0].closed).toBe(1000);
      showPage();
      expect(sockets).toHaveLength(2);
    });

    it('close() removes the hide hook and its timer', () => {
      const { client, hasHide, hidePage } = setup();
      hidePage();
      client.close();
      expect(hasHide()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });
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
