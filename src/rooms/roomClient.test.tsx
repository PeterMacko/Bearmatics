// SCRUM-368: the room connection module with a fake WebSocket and fake time.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSE,
  ROOMS_PROTOCOL_VERSION,
  TRAIL_LIMIT_MS,
  type PexesoSnapshot,
  type RoomGame,
  type TrailSnapshot,
} from '../../shared/roomsProtocol';
import { PEXESO_SETS } from '../logic/pexeso';
import {
  BACKOFF_MAX_MS,
  CONNECT_TIMEOUT_MS,
  createRoomClient,
  HEARTBEAT_MS,
  MAX_FAILED_OPENS,
  SILENCE_MS,
  WAKE_ANSWER_MS,
  type RoomClientEvent,
  type SocketLike,
} from './roomClient';
import {
  LIVE_ROOMS_URL,
  newTabId,
  PREVIEW_ROOMS_URL,
  roomsUrl,
  TAB_ID_KEY,
  tabId,
} from './roomsUrl';

const v = ROOMS_PROTOCOL_VERSION;
const TAB = 'abcdefghijklmnop';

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
  // server side
  accept() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(m: unknown) {
    this.onmessage?.({ data: typeof m === 'string' ? m : JSON.stringify(m) });
  }
  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const LOOK = { fur: 7, background: 0, head: 5, neck: 1, eyes: 3 } as const;
const TWO: PexesoSnapshot['seats'] = [
  { seat: 1, look: LOOK, presence: 'here', pairs: 0, ready: true, race: null },
  { seat: 2, look: null, presence: 'here', pairs: 0, ready: true, race: null },
];
const snap = (over: Partial<PexesoSnapshot> = {}): PexesoSnapshot => ({
  code: '0042',
  game: 'pexeso',
  settings: { size: 6, set: 'classic' },
  phase: 'waiting',
  you: 1,
  board: [],
  open: [],
  closing: false,
  turn: 1,
  seats: [{ seat: 1, look: null, presence: 'here', pairs: 0, ready: true, race: null }],
  result: null,
  ...over,
});
const tsnap = (over: Partial<TrailSnapshot> = {}): TrailSnapshot => ({
  code: '0042',
  phase: 'waiting',
  you: 1,
  seats: [{ seat: 1, look: null, presence: 'here', pairs: 0, ready: true, race: null }],
  game: 'trail',
  settings: { level: 9 },
  goAt: null,
  limitMs: TRAIL_LIMIT_MS[9],
  puzzle: null,
  mine: null,
  result: null,
  ...over,
});

function setup() {
  const sockets: FakeSocket[] = [];
  let wake: (() => void) | undefined;
  const events: RoomClientEvent[] = [];
  const client = createRoomClient({
    url: 'wss://rooms.test/',
    tab: TAB,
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
  client.subscribe((e) => events.push(e));
  return { client, sockets, events, last: () => sockets[sockets.length - 1], wake: () => wake?.() };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('room client: create, join, messages', () => {
  it('creates a room, then reconnects with the code it got (same tab id)', () => {
    const { client, sockets, events, last } = setup();
    client.create('pexeso', { size: 10, set: 'classic' }, false, null);
    expect(last().url).toBe(
      `wss://rooms.test/ws?v=${v}&op=create&tab=${TAB}&game=pexeso&size=10&set=classic&public=0`,
    );
    last().accept();
    last().receive({ v, t: 'state', s: snap(), now: 1 });
    expect(client.state?.code).toBe('0042');
    expect(events).toContainEqual({ type: 'state', state: snap() });
    last().drop();
    vi.advanceTimersByTime(250);
    expect(sockets).toHaveLength(2);
    expect(last().url).toBe(`wss://rooms.test/ws?v=${v}&op=join&tab=${TAB}&code=0042`);
  });

  it('SCRUM-391: create sends the card set; a state without a known set is dropped', () => {
    for (const set of PEXESO_SETS) {
      const { client, last, events } = setup();
      client.create('pexeso', { size: 15, set }, true, null);
      expect(last().url).toBe(
        `wss://rooms.test/ws?v=${v}&op=create&tab=${TAB}&game=pexeso&size=15&set=${set}&public=1`,
      );
      last().accept();
      last().receive({
        v,
        t: 'state',
        s: snap({ settings: { size: 15, set: 'Classic' as never } }),
        now: 1,
      });
      last().receive({ v, t: 'state', s: { ...snap(), settings: undefined }, now: 1 });
      expect(events.filter((e) => e.type === 'state')).toEqual([]);
      expect(client.state).toBeNull();
      last().receive({ v, t: 'state', s: snap({ settings: { size: 15, set } }), now: 1 });
      expect(client.state?.game === 'pexeso' && client.state.settings.set).toBe(set);
      // reconnects join by code: no set in the address
      last().drop();
      vi.advanceTimersByTime(250);
      expect(last().url).toBe(`wss://rooms.test/ws?v=${v}&op=join&tab=${TAB}&code=0042`);
      client.close();
    }
  });

  it('SCRUM-429: a join from the public list sends from=list once; reconnects are plain rejoins', () => {
    const { client, last } = setup();
    client.join('0042', { listed: true });
    expect(last().url).toBe(`wss://rooms.test/ws?v=${v}&op=join&tab=${TAB}&code=0042&from=list`);
    last().accept();
    last().receive({ v, t: 'state', s: snap({ phase: 'playing', you: 2, seats: TWO }), now: 1 });
    last().drop();
    vi.advanceTimersByTime(250);
    expect(last().url).toBe(`wss://rooms.test/ws?v=${v}&op=join&tab=${TAB}&code=0042`);
    client.close();
    // a keypad join (and a rejoin after reload) is never listed
    const t = setup();
    t.client.join('1234');
    expect(t.last().url).not.toContain('from=');
    t.client.join('1234', { listed: false });
    expect(t.last().url).toBe(`wss://rooms.test/ws?v=${v}&op=join&tab=${TAB}&code=1234`);
  });

  it('sends flips, play again and leave with the protocol version', () => {
    const { client, last, events } = setup();
    client.join('1234');
    expect(last().url).toContain('op=join');
    expect(last().url).toContain('code=1234');
    client.flip(3); // not open yet: dropped
    last().accept();
    client.flip(3);
    client.playAgain();
    client.leave();
    expect(last().sent.map((s) => JSON.parse(s))).toEqual([
      { v, t: 'flip', i: 3 },
      { v, t: 'again' },
      { v, t: 'leave' },
    ]);
    expect(events.at(-1)).toEqual({ type: 'ended', reason: 'left' });
    expect(client.status).toBe('ended');
  });

  it('passes state events on (seat events replace the old friend messages)', () => {
    const { client, last, events } = setup();
    client.join('1234');
    last().accept();
    const s = snap({ phase: 'playing', you: 2, seats: TWO });
    const evs = [
      { k: 'flip', i: 2, seat: 1 },
      { k: 'joined', seat: 3 },
      { k: 'away', seat: 3 },
      { k: 'back', seat: 3 },
      { k: 'left', seat: 3 },
      { k: 'start' },
      { k: 'again', seat: 2 },
    ] as const;
    for (const ev of evs) last().receive({ v, t: 'state', s, ev, now: 5 });
    // the v4 friend messages are no state: nothing is emitted for them
    last().receive({ v, t: 'friend-away' });
    last().receive({ v, t: 'friend-left' });
    expect(events.filter((e) => e.type !== 'status')).toEqual(
      evs.map((ev) => ({ type: 'state', state: s, ev })),
    );
  });

  it('SCRUM-437: start() sends {t:"start"}; a start before open is dropped', () => {
    const { client, last } = setup();
    client.create('pexeso', { size: 6, set: 'classic' }, true, null);
    client.start();
    last().accept();
    client.start();
    expect(last().sent.map((x) => JSON.parse(x))).toEqual([{ v, t: 'start' }]);
  });

  it('SCRUM-437: the bear look goes into the address as look=fur.background.head.neck.eyes', () => {
    const t = setup();
    t.client.create('pexeso', { size: 6, set: 'classic' }, false, LOOK);
    expect(t.last().url).toBe(
      `wss://rooms.test/ws?v=${v}&op=create&tab=${TAB}&game=pexeso&size=6&set=classic&public=0&look=7.0.5.1.3`,
    );
    // the reconnect after the first state keeps the look (the server keeps the first one)
    t.last().accept();
    t.last().receive({ v, t: 'state', s: snap(), now: 1 });
    t.last().drop();
    vi.advanceTimersByTime(250);
    expect(t.last().url).toBe(
      `wss://rooms.test/ws?v=${v}&op=join&tab=${TAB}&code=0042&look=7.0.5.1.3`,
    );
    t.client.close();
    // join: listed + look; a guest sends no look
    t.client.join('0042', { listed: true, look: LOOK });
    expect(t.last().url).toBe(
      `wss://rooms.test/ws?v=${v}&op=join&tab=${TAB}&code=0042&from=list&look=7.0.5.1.3`,
    );
    t.client.join('0042', { look: null });
    expect(t.last().url).toBe(`wss://rooms.test/ws?v=${v}&op=join&tab=${TAB}&code=0042`);
    t.client.join('0042');
    expect(t.last().url).not.toContain('look');
    // a look out of range is never sent (the server would refuse the whole address)
    t.client.join('0042', { look: { ...LOOK, eyes: 4 } });
    expect(t.last().url).toBe(`wss://rooms.test/ws?v=${v}&op=join&tab=${TAB}&code=0042`);
    t.client.create('pexeso', { size: 6, set: 'classic' }, false, { ...LOOK, fur: -1 });
    expect(t.last().url).not.toContain('look');
  });

  it('SCRUM-437 review #1/#2: again-slow-down is NOT terminal: an event, the socket stays open, play again can be sent later', () => {
    const { client, sockets, last, events } = setup();
    client.create('pexeso', { size: 6, set: 'classic' }, true, null);
    last().accept();
    last().receive({ v, t: 'state', s: snap({ phase: 'ended', seats: TWO }), now: 1 });
    client.playAgain();
    last().receive({ v, t: 'again-slow-down' });
    expect(events.at(-1)).toEqual({ type: 'again-slow-down' });
    expect(client.status).toBe('open');
    expect(events.filter((e) => e.type === 'ended')).toEqual([]);
    expect(client.state?.phase).toBe('ended'); // the end screen stays
    expect(sockets).toHaveLength(1);
    expect(last().closed).toBeFalsy();
    client.playAgain();
    expect(last().sent.map((x) => JSON.parse(x))).toEqual([
      { v, t: 'again' },
      { v, t: 'again' },
    ]);
  });

  it('SCRUM-437: cancelled (message or close code 4008) ends without reconnecting', () => {
    for (const how of ['message', 'close'] as const) {
      const { client, sockets, last, events } = setup();
      client.join('1234');
      last().accept();
      if (how === 'message') last().receive({ v, t: 'cancelled' });
      last().drop(CLOSE.cancelled);
      vi.advanceTimersByTime(10_000);
      expect(sockets).toHaveLength(1);
      expect(client.status).toBe('ended');
      expect(events.filter((e) => e.type === 'ended')).toEqual([
        { type: 'ended', reason: 'cancelled' },
      ]);
    }
  });

  it('SCRUM-437: a v4-shaped snapshot (tuples, no seats) is dropped', () => {
    const { client, last, events } = setup();
    client.join('1234');
    last().accept();
    const { seats: _seats, ...rest } = snap();
    const v4 = { ...rest, scores: [0, 0], again: [false, false], friend: 'none' };
    last().receive({ v, t: 'state', s: v4, now: 1 });
    expect(client.state).toBeNull();
    expect(events.filter((e) => e.type === 'state')).toEqual([]);
  });

  it.each(['full', 'no-game', 'expired', 'slow-down', 'bad', 'cancelled'] as const)(
    '%s ends the connection without reconnecting',
    (t) => {
      const { client, sockets, last, events } = setup();
      client.join('1234');
      last().accept();
      last().receive({ v, t });
      last().drop(4002);
      vi.advanceTimersByTime(10_000);
      expect(sockets).toHaveLength(1);
      expect(events.filter((e) => e.type === 'ended')).toEqual([{ type: 'ended', reason: t }]);
    },
  );

  it('a version mismatch ends as "version" (server message, other version or close code)', () => {
    for (const msg of [
      { v, t: 'version' },
      { v: v + 1, t: 'state', s: snap() },
    ]) {
      const { client, last, events } = setup();
      client.join('1234');
      last().accept();
      last().receive(msg);
      expect(events.at(-1)).toEqual({ type: 'ended', reason: 'version' });
    }
    const { client, last, events } = setup();
    client.join('1234');
    last().drop(CLOSE.version);
    expect(events.at(-1)).toEqual({ type: 'ended', reason: 'version' });
  });

  it('a seat taken by another tab with the same id ends as "replaced"', () => {
    const { client, last, events, sockets } = setup();
    client.join('1234');
    last().accept();
    last().drop(CLOSE.replaced);
    vi.advanceTimersByTime(5000);
    expect(sockets).toHaveLength(1);
    expect(events.at(-1)).toEqual({ type: 'ended', reason: 'replaced' });
  });
});

describe('room client: trail race (protocol 6)', () => {
  const PUZZLE = { size: 4 as const, clues: [0, 5, 10, 15], walls: [[1, 2] as const] };
  const LINE = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12];

  it('create(trail) builds game=trail&level (no size/set); reconnects join by code', () => {
    for (const level of [9, 10, 11, 12] as const) {
      const { client, last } = setup();
      client.create('trail', { level }, true, LOOK);
      expect(last().url).toBe(
        `wss://rooms.test/ws?v=${v}&op=create&tab=${TAB}&game=trail&level=${level}&public=1&look=7.0.5.1.3`,
      );
      last().accept();
      last().receive({ v, t: 'state', s: tsnap({ settings: { level } }), now: 1 });
      expect(client.state).toEqual(tsnap({ settings: { level } }));
      last().drop();
      vi.advanceTimersByTime(250);
      expect(last().url).toBe(
        `wss://rooms.test/ws?v=${v}&op=join&tab=${TAB}&code=0042&look=7.0.5.1.3`,
      );
      client.close();
    }
    const t = setup();
    t.client.create('trail', { level: 9 }, false, null);
    expect(t.last().url).toBe(
      `wss://rooms.test/ws?v=${v}&op=create&tab=${TAB}&game=trail&level=9&public=0`,
    );
  });

  it('create (Pexeso) now says game=pexeso', () => {
    const { client, last } = setup();
    client.create('pexeso', { size: 6, set: 'pokemon' }, false, null);
    expect(last().url).toBe(
      `wss://rooms.test/ws?v=${v}&op=create&tab=${TAB}&game=pexeso&size=6&set=pokemon&public=0`,
    );
  });

  it('rv-server #2: a game/settings mismatch the types let through creates with the game defaults', () => {
    const { client, last } = setup();
    client.create('pexeso' as RoomGame, { level: 10 }, false, null);
    expect(last().url).toBe(
      `wss://rooms.test/ws?v=${v}&op=create&tab=${TAB}&game=pexeso&size=6&set=classic&public=0`,
    );
    client.close();
    const t = setup();
    t.client.create('trail' as RoomGame, { size: 15, set: 'classic' }, true, null);
    expect(t.last().url).toBe(
      `wss://rooms.test/ws?v=${v}&op=create&tab=${TAB}&game=trail&level=9&public=1`,
    );
    expect(t.last().url).not.toContain('undefined');
  });

  it('protocol 7: setSettings sends the full Pexeso settings object as given', () => {
    const { client, last } = setup();
    client.create('pexeso', { size: 10, set: 'pokemon' }, true, null);
    last().accept();
    client.setSettings({ size: 15, set: 'classic' });
    expect(last().sent).toEqual([
      `{"v":${v},"t":"settings","settings":{"size":15,"set":"classic"}}`,
    ]);
  });

  it('protocol 7: a snapshot whose settings fail the game definition is dropped', () => {
    const { client, last, events } = setup();
    client.join('0042');
    last().accept();
    const bad: unknown[] = [
      tsnap({ settings: { level: 13 as never } }),
      tsnap({ settings: { level: '9' as never } }),
      tsnap({ settings: { level: 9, size: 6 } as never }),
      tsnap({ settings: {} as never }),
      tsnap({ settings: { size: 6, set: 'classic' } as never }),
      { ...tsnap(), settings: null },
      { ...tsnap(), level: 9 },
      snap({ settings: { size: 6 } as never }),
      snap({ settings: { size: 7, set: 'classic' } as never }),
      snap({ settings: { level: 9 } as never }),
      { ...snap(), size: 6, set: 'classic' },
    ];
    for (const s of bad) last().receive({ v, t: 'state', s, now: 1 });
    expect(events.filter((e) => e.type === 'state')).toEqual([]);
    expect(client.state).toBeNull();
    last().receive({ v, t: 'state', s: tsnap({ settings: { level: 11 } }), now: 1 });
    expect(client.state?.settings).toEqual({ level: 11 });
    last().receive({
      v,
      t: 'state',
      s: snap({ settings: { size: 15, set: 'pokemon' } }),
      ev: { k: 'settings', settings: { size: 15, set: 'pokemon' } },
      now: 2,
    });
    expect(events.at(-1)).toEqual({
      type: 'state',
      state: snap({ settings: { size: 15, set: 'pokemon' } }),
      ev: { k: 'settings', settings: { size: 15, set: 'pokemon' } },
    });
  });

  it('setSettings and sendLine send exact messages (only on an open socket)', () => {
    const { client, last } = setup();
    client.join('0042');
    client.setSettings({ level: 11 }); // not open: dropped
    last().accept();
    client.setSettings({ level: 12 });
    client.sendLine(LINE);
    expect(last().sent.map((s) => JSON.parse(s))).toEqual([
      { v, t: 'settings', settings: { level: 12 } },
      { v, t: 'line', line: LINE },
    ]);
    expect(last().sent[0]).toBe(`{"v":${v},"t":"settings","settings":{"level":12}}`);
  });

  it('parses trail snapshots as is; a snapshot with a solution (or any extra key) is dropped', () => {
    const { client, last, events } = setup();
    client.join('0042');
    last().accept();
    const playing = tsnap({
      phase: 'playing',
      goAt: 1000,
      puzzle: PUZZLE,
      seats: [
        {
          seat: 1,
          look: null,
          presence: 'here',
          pairs: 0,
          ready: true,
          race: { state: 'finished', ms: 4321 },
        },
        {
          seat: 2,
          look: null,
          presence: 'away',
          pairs: 0,
          ready: true,
          race: { state: 'solving', ms: null },
        },
      ],
      mine: LINE,
    });
    last().receive({
      v,
      t: 'state',
      s: { ...playing, puzzle: { ...PUZZLE, solution: LINE } },
      now: 1,
    });
    last().receive({ v, t: 'state', s: { ...playing, solution: LINE }, now: 1 });
    last().receive({ v, t: 'state', s: { ...playing, size: 6 }, now: 1 });
    expect(client.state).toBeNull();
    expect(events.filter((e) => e.type === 'state')).toEqual([]);
    last().receive({ v, t: 'state', s: playing, ev: { k: 'finished', seat: 1, ms: 4321 }, now: 1 });
    expect(client.state).toEqual(playing);
    expect(events.at(-1)).toEqual({
      type: 'state',
      state: playing,
      ev: { k: 'finished', seat: 1, ms: 4321 },
    });
  });

  it('server clock: state now first, then the lowest round-trip pong; one ping per socket in a trail room', () => {
    let clock = 10_000;
    const sockets: FakeSocket[] = [];
    const client = createRoomClient({
      url: 'wss://rooms.test',
      tab: TAB,
      now: () => clock,
      page: null,
      socket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
    });
    expect(client.serverOffset).toBeNull();
    expect(client.serverNow()).toBe(10_000);
    client.join('0042');
    const s = sockets[0];
    s.accept();
    s.receive({ v, t: 'state', s: tsnap(), now: 15_000 });
    expect(client.serverOffset).toBe(5000);
    // the trail room asked for one clock sample at once
    expect(s.sent.map((x) => JSON.parse(x))).toEqual([{ v, t: 'ping', c: 1 }]);
    s.receive({ v, t: 'state', s: tsnap(), now: 15_000 });
    expect(s.sent).toHaveLength(1);
    clock += 100; // rtt 100
    s.receive({ v, t: 'pong', c: 1, now: 15_000 });
    expect(client.serverOffset).toBe(15_000 + 50 - 10_100);
    client.ping();
    clock += 300; // worse rtt: ignored
    s.receive({ v, t: 'pong', c: 2, now: 99_999 });
    expect(client.serverOffset).toBe(4950);
    // state `now` no longer overrides a pong sample
    s.receive({ v, t: 'state', s: tsnap(), now: 1 });
    expect(client.serverOffset).toBe(4950);
    expect(client.serverNow()).toBe(clock + 4950);
    // a new socket pings again
    s.drop();
    vi.advanceTimersByTime(250);
    const s2 = sockets[1];
    s2.accept();
    s2.receive({ v, t: 'state', s: tsnap(), now: 1 });
    expect(s2.sent.map((x) => JSON.parse(x))).toEqual([{ v, t: 'ping', c: 3 }]);
    client.close();
  });

  it("review #3: after a reconnect the new socket's first pong replaces the offset, even with a higher rtt", () => {
    let clock = 10_000;
    const sockets: FakeSocket[] = [];
    const client = createRoomClient({
      url: 'wss://rooms.test',
      tab: TAB,
      now: () => clock,
      page: null,
      socket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
    });
    client.join('0042');
    const s = sockets[0];
    s.accept();
    s.receive({ v, t: 'state', s: tsnap(), now: 15_000 });
    clock += 20; // rtt 20
    s.receive({ v, t: 'pong', c: 1, now: 15_000 });
    expect(client.serverOffset).toBe(15_000 + 10 - 10_020); // 4990
    // the device clock jumps 60 s ahead (NTP / manual change), the socket drops
    clock += 60_000;
    s.drop();
    vi.advanceTimersByTime(250);
    const s2 = sockets[1];
    s2.accept();
    // the old offset stays until the new socket's pong (a state `now` does not replace it)
    s2.receive({ v, t: 'state', s: tsnap(), now: 15_100 });
    expect(client.serverOffset).toBe(4990);
    expect(s2.sent.map((x) => JSON.parse(x))).toEqual([{ v, t: 'ping', c: 2 }]);
    const sentAt = clock;
    clock += 200; // rtt 200 > 20: still taken (first pong of this socket)
    s2.receive({ v, t: 'pong', c: 2, now: 15_200 });
    expect(client.serverOffset).toBe(Math.round(15_200 + 100 - (sentAt + 200)));
    expect(client.serverNow()).toBe(15_300);
    // a later, worse pong on the same socket is ignored again
    client.ping();
    clock += 500;
    s2.receive({ v, t: 'pong', c: 3, now: 99_999 });
    expect(client.serverNow()).toBe(15_300 + 500);
    client.close();
  });

  it('a pexeso room never pings by itself', () => {
    const { client, last } = setup();
    client.join('0042');
    last().accept();
    last().receive({ v, t: 'state', s: snap(), now: 1 });
    expect(last().sent).toEqual([]);
  });
});

describe('room client: reconnect rules from the spike', () => {
  it('sends a heartbeat every 4 s and reconnects after 9 s of silence', () => {
    const { client, sockets, last } = setup();
    client.join('1234');
    const first = last();
    first.accept();
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(first.sent).toEqual(['hb']);
    first.receive('hb-ok');
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(first.sent).toEqual(['hb', 'hb']);
    // no answers any more (silently dead socket): reconnect once 9 s passed since the last message
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(sockets).toHaveLength(2);
    expect(first.closed).toBe(1000);
    expect(client.status).toBe('reconnecting');
  });

  it('backs off 250, 500, 1000, 2000, 2000 ms between failed attempts', () => {
    const { client, sockets, last } = setup();
    client.join('1234');
    const gaps: number[] = [];
    for (let k = 0; k < 5; k++) {
      last().drop(1006);
      const n = sockets.length;
      let waited = 0;
      while (sockets.length === n) {
        vi.advanceTimersByTime(50);
        waited += 50;
      }
      gaps.push(waited);
    }
    expect(gaps).toEqual([250, 500, 1000, 2000, BACKOFF_MAX_MS]);
    last().accept(); // success resets the backoff
    last().drop(1006);
    vi.advanceTimersByTime(250);
    expect(sockets).toHaveLength(7);
  });

  it('gives up a connect attempt after 5 s and tries again', () => {
    const { client, sockets, last } = setup();
    client.join('1234');
    const first = last();
    vi.advanceTimersByTime(CONNECT_TIMEOUT_MS - 1);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(first.readyState).toBe(3);
    vi.advanceTimersByTime(250);
    expect(sockets).toHaveLength(2);
  });

  it('on visible/online pings and reconnects when there is no answer in 2.5 s', () => {
    const { client, sockets, last, wake } = setup();
    client.join('1234');
    last().accept();
    wake();
    expect(last().sent).toEqual(['hb']);
    last().receive('hb-ok'); // alive: stays
    vi.advanceTimersByTime(WAKE_ANSWER_MS);
    expect(sockets).toHaveLength(1);
    wake();
    vi.advanceTimersByTime(WAKE_ANSWER_MS - 1);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);
  });

  it('SCRUM-371: never sends create again when no state arrived (no orphan rooms)', () => {
    // (1) opened, then dropped before the first state
    let t = setup();
    t.client.create('pexeso', { size: 6, set: 'classic' }, false, null);
    t.last().accept();
    t.last().drop(1006);
    vi.advanceTimersByTime(30_000);
    expect(t.sockets.filter((s) => s.url.includes('op=create'))).toHaveLength(1);
    expect(t.sockets).toHaveLength(1);
    expect(t.events.at(-1)).toEqual({ type: 'ended', reason: 'unreachable' });
    // (2) refused before it opened
    t = setup();
    t.client.create('pexeso', { size: 6, set: 'classic' }, false, null);
    t.last().drop(1006);
    vi.advanceTimersByTime(30_000);
    expect(t.sockets).toHaveLength(1);
    expect(t.events.at(-1)).toEqual({ type: 'ended', reason: 'unreachable' });
    // (3) connect timeout
    t = setup();
    t.client.create('pexeso', { size: 6, set: 'classic' }, false, null);
    vi.advanceTimersByTime(CONNECT_TIMEOUT_MS + 30_000);
    expect(t.sockets).toHaveLength(1);
    expect(t.events.at(-1)).toEqual({ type: 'ended', reason: 'unreachable' });
    // (4) open but silent (heartbeat gives up): no second create either
    t = setup();
    t.client.create('pexeso', { size: 6, set: 'classic' }, false, null);
    t.last().accept();
    vi.advanceTimersByTime(SILENCE_MS + HEARTBEAT_MS * 2);
    expect(t.sockets).toHaveLength(1);
    expect(t.client.status).toBe('ended');
  });

  it('SCRUM-371: a server that never accepts (403/404/426 arrive as 1006) ends after 8 tries', () => {
    const { client, sockets, last, events } = setup();
    client.join('1234');
    for (let k = 0; k < 20; k++) {
      last().drop(1006);
      vi.advanceTimersByTime(BACKOFF_MAX_MS);
    }
    expect(sockets).toHaveLength(MAX_FAILED_OPENS);
    expect(client.status).toBe('ended');
    expect(events.filter((e) => e.type === 'ended')).toEqual([
      { type: 'ended', reason: 'unreachable' },
    ]);
  });

  it('SCRUM-371: during a game it keeps trying while the server still keeps the seat (10 min)', () => {
    const { client, sockets, last } = setup();
    client.join('1234');
    last().accept();
    last().receive({ v, t: 'state', s: snap({ phase: 'playing', you: 2, seats: TWO }), now: 1 });
    last().drop(1006);
    for (let k = 0; k < 200; k++) {
      last().drop(1006);
      vi.advanceTimersByTime(BACKOFF_MAX_MS);
    }
    expect(client.status).toBe('reconnecting'); // ~400 s: still trying
    const tried = sockets.length;
    expect(tried).toBeGreaterThan(MAX_FAILED_OPENS);
    for (let k = 0; k < 150 && client.status !== 'ended'; k++) {
      last().drop(1006);
      vi.advanceTimersByTime(BACKOFF_MAX_MS);
    }
    expect(client.status).toBe('ended');
    // a successful reconnect in between resets everything
    const t = setup();
    t.client.join('1234');
    t.last().accept();
    for (let k = 0; k < 7; k++) {
      t.last().drop(1006);
      vi.advanceTimersByTime(BACKOFF_MAX_MS);
    }
    t.last().accept();
    for (let k = 0; k < 7; k++) {
      t.last().drop(1006);
      vi.advanceTimersByTime(BACKOFF_MAX_MS);
    }
    expect(t.client.status).not.toBe('ended');
  });

  it('close() stops everything (no reconnect, no heartbeat)', () => {
    const { client, sockets, last } = setup();
    client.join('1234');
    last().accept();
    client.close();
    vi.advanceTimersByTime(SILENCE_MS * 3);
    expect(sockets).toHaveLength(1);
    expect(last().sent).toEqual([]);
  });

  it('ping reports the round trip', () => {
    const { client, last, events } = setup();
    client.join('1234');
    last().accept();
    client.ping();
    vi.advanceTimersByTime(40);
    last().receive({ v, t: 'pong', c: 1, now: 123 });
    expect(events.at(-1)).toEqual({ type: 'pong', rttMs: 40, serverNow: 123 });
  });
});

describe('rooms address and tab id', () => {
  it('live app -> live rooms; anything else -> preview rooms', () => {
    expect(roomsUrl({ hostname: 'bearmatics.pro22.workers.dev', search: '' }, undefined)).toBe(
      LIVE_ROOMS_URL,
    );
    expect(
      roomsUrl({ hostname: 'feat-x-bearmatics.pro22.workers.dev', search: '' }, undefined),
    ).toBe(PREVIEW_ROOMS_URL);
    expect(roomsUrl({ hostname: 'localhost', search: '' }, undefined)).toBe(PREVIEW_ROOMS_URL);
  });

  it('local/e2e override by ?rooms= or VITE_ROOMS_URL, never on the live host', () => {
    const local = { hostname: '127.0.0.1', search: '?rooms=ws://127.0.0.1:8790' };
    expect(roomsUrl(local, undefined)).toBe('ws://127.0.0.1:8790');
    expect(roomsUrl({ hostname: 'localhost', search: '' }, 'ws://localhost:8790')).toBe(
      'ws://localhost:8790',
    );
    expect(
      roomsUrl({ hostname: 'bearmatics.pro22.workers.dev', search: '?rooms=wss://evil.example' }),
    ).toBe(LIVE_ROOMS_URL);
    expect(
      roomsUrl({ hostname: 'localhost', search: '?rooms=javascript:alert(1)' }, undefined),
    ).toBe(PREVIEW_ROOMS_URL);
  });

  it('keeps one random tab id per tab in sessionStorage', () => {
    sessionStorage.removeItem(TAB_ID_KEY);
    const id = tabId();
    expect(id).toMatch(/^[a-z0-9]{16}$/);
    expect(sessionStorage.getItem(TAB_ID_KEY)).toBe(id);
    expect(tabId()).toBe(id);
    expect(newTabId()).not.toBe(newTabId());
    sessionStorage.setItem(TAB_ID_KEY, 'bad id');
    expect(tabId()).not.toBe('bad id');
  });
});
