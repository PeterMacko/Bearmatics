// SCRUM-447: Trail race rooms through the Worker and the Room/Lobby Durable Objects (fake
// Cloudflare parts, stubs await a tick): create strictness, the countdown -> go alarm, the raw
// messages (no puzzle before go, never a solution, never another seat's line), lines, server
// timing, round end, leave, reload, lobby rows with the game and level, a stored v5/v6 room on wake,
// the local e2e time limit, and the exact JSON keys of both games (AC11).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSE,
  ROOM_AWAY_MS,
  ROOM_WAIT_MS,
  ROOMS_PROTOCOL_VERSION,
  TRAIL_COUNTDOWN_MS,
  TRAIL_LIMIT_MS,
} from '../shared/roomsProtocol';
import type { TrailPuzzle } from '../src/logic/numberTrail';
import { localTrailLimit } from './index';
import type { LobbyEntry } from './lobby';
import { TRAIL_GO_LATE_MS } from './room';
import { codeOf, firstMsg, installFakeRuntime, load, tab, type FakeResponse } from './testRuntime';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));

const v = ROOMS_PROTOCOL_VERSION;
installFakeRuntime();

type W = Awaited<ReturnType<typeof load>>;
type Inner = {
  state: {
    phase: string;
    trail: { puzzle: TrailPuzzle | null; goAt: number | null; limitMs: number } | null;
  } | null;
  rng: () => number;
  alarm(): Promise<void>;
};
type Msg = {
  t: string;
  s?: Record<string, unknown> & { phase?: string };
  ev?: unknown;
  now?: number;
};

const T0 = 1_800_000_000_000;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

function seeded(seed = 1): () => number {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}

const createTrail = (w: W, level: number | string, pub = false, ip?: string, t = tab()) =>
  w.call(`op=create&game=trail&level=${level}&public=${pub ? 1 : 0}&tab=${t}`, ip);
const inner = (w: W, code: string) => w.rooms.get(code)!.room as unknown as Inner;
const ctxOf = (w: W, code: string) => w.rooms.get(code)!.ctx;
const seatWs = (w: W, code: string, seat: number) =>
  ctxOf(w, code).sockets.filter((s) => s.tags.includes(`s${seat}`) && s.readyState === 1)[0];
const send = (w: W, code: string, seat: number, m: object) =>
  w.rooms
    .get(code)!
    .room.webSocketMessage(seatWs(w, code, seat) as never, JSON.stringify({ v, ...m }));
/** Raw strings a player's browser received. */
const raw = (r: FakeResponse) => r.webSocket!.peer!.sent;
const msgs = (r: FakeResponse) => r.webSocket!.got as unknown as Msg[];
const lastState = (r: FakeResponse) =>
  msgs(r)
    .filter((m) => m.t === 'state')
    .at(-1)!;
/** Cloudflare drops a fired alarm, then runs the handler. */
async function fireAlarm(w: W, code: string) {
  ctxOf(w, code).storage.alarm = null;
  await inner(w, code).alarm();
}

/** A trail room with 3 players (creator + 2 joins). */
async function three(w: W, level = 9, pub = false) {
  const a = await createTrail(w, level, pub);
  expect(firstMsg(a)).toBe('state');
  const code = codeOf(a);
  const b = await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.2');
  const c = await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.3');
  inner(w, code).rng = seeded(7);
  return { a, b, c, code, all: [a, b, c] };
}

/** Start -> go (alarm at goAt). */
async function toGo(w: W, code: string) {
  await send(w, code, 1, { t: 'start' });
  vi.setSystemTime(Date.now() + TRAIL_COUNTDOWN_MS);
  await fireAlarm(w, code);
  expect(inner(w, code).state!.phase).toBe('playing');
  return inner(w, code).state!.trail!;
}

describe('trail create through the Worker', () => {
  it('game=trail&level=9..12 creates a trail room; bad game/level = bad before any room call', async () => {
    const w = await load();
    for (const level of [9, 10, 11, 12]) {
      const r = await createTrail(w, level);
      expect(firstMsg(r)).toBe('state');
      expect(lastState(r).s).toMatchObject({
        game: 'trail',
        settings: { level },
        phase: 'waiting',
        goAt: null,
      });
    }
    const calls = w.roomCalls();
    for (const bad of [
      'op=create&game=trail&level=8&public=0',
      'op=create&game=trail&level=09&public=0',
      'op=create&game=trail&level=9&level=10&public=0',
      'op=create&game=trail&level=9&size=6&public=0',
      'op=create&game=trail&level=9&set=classic&public=0',
      'op=create&game=trail&public=0',
      'op=create&level=9&public=0',
      'op=create&game=race&level=9&public=0',
      'op=create&game=pexeso&size=6&set=classic&level=9&public=0',
      'op=create&size=6&set=classic&public=0',
    ]) {
      const r = await w.call(`${bad}&tab=${tab()}`);
      expect(firstMsg(r), bad).toBe('bad');
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.bad);
    }
    expect(w.roomCalls()).toBe(calls);
  });

  it('a v5 app gets version on /ws (create and join) and on /lobby', async () => {
    const w = await load();
    for (const q of [
      `v=5&op=create&size=6&set=classic&public=0&tab=${tab()}`,
      `v=5&op=join&code=1234&tab=${tab()}`,
    ]) {
      const r = (await w.mod.default.fetch(
        new Request(`https://rooms.test/ws?${q}`, {
          headers: { Upgrade: 'websocket', Origin: 'http://localhost:5173' },
        }),
        w.env as never,
      )) as unknown as FakeResponse;
      expect(r.webSocket!.got).toEqual([{ v, t: 'version' }]);
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.version);
    }
    const hub = await w.hub('v=5');
    expect(hub.webSocket!.got).toEqual([{ v, t: 'version' }]);
    expect(w.roomCalls()).toBe(0);
  });
});

describe('trail race: 3 players through the Room', () => {
  it('level from the creator only; Start by a non-creator ignored; countdown -> go by alarm', async () => {
    const w = await load();
    const { a, b, c, code, all } = await three(w);
    const st = ctxOf(w, code).storage;
    // level: non-creator ignored (no write, no send)
    let writes = st.writes;
    let sent = raw(b).length;
    await send(w, code, 2, { t: 'settings', settings: { level: 12 } });
    await send(w, code, 1, { t: 'settings', settings: { level: 9 } }); // same level
    await send(w, code, 1, { t: 'settings', settings: { level: 13 } }); // junk
    expect(st.writes).toBe(writes);
    expect(raw(b).length).toBe(sent);
    await send(w, code, 1, { t: 'settings', settings: { level: 10 } });
    for (const r of all)
      expect(lastState(r)).toMatchObject({ ev: { k: 'settings', settings: { level: 10 } } });
    // start from seat 2: ignored
    writes = st.writes;
    sent = raw(c).length;
    await send(w, code, 2, { t: 'start' });
    expect(st.writes).toBe(writes);
    expect(raw(c).length).toBe(sent);
    // Start: countdown on all 3 in this one call, goAt 3 s ahead, alarm at goAt
    const startAt = Date.now();
    await send(w, code, 1, { t: 'start' });
    for (const r of all) {
      const m = lastState(r);
      expect(m.ev).toEqual({ k: 'countdown' });
      expect(m.s).toMatchObject({
        phase: 'countdown',
        goAt: startAt + TRAIL_COUNTDOWN_MS,
        puzzle: null,
      });
    }
    expect(st.alarm).toBe(startAt + TRAIL_COUNTDOWN_MS);
    // a line before go: ignored
    writes = st.writes;
    await send(w, code, 2, { t: 'line', line: [0, 1, 2, 3] });
    expect(st.writes).toBe(writes);
    // no puzzle in any message before go
    for (const r of all)
      for (const text of raw(r)) expect(text).not.toMatch(/clues|walls|solution/);
    // go
    vi.setSystemTime(startAt + TRAIL_COUNTDOWN_MS);
    await fireAlarm(w, code);
    const puzzles = all.map((r) => {
      const m = lastState(r);
      expect(m.ev).toEqual({ k: 'go' });
      return m.s!.puzzle;
    });
    expect(puzzles[1]).toEqual(puzzles[0]);
    expect(puzzles[2]).toEqual(puzzles[0]);
    expect(puzzles[0]).toMatchObject({ size: 4 });
    expect(st.alarm).toBe(startAt + TRAIL_COUNTDOWN_MS + TRAIL_LIMIT_MS[10]);
    for (const r of all) for (const text of raw(r)) expect(text).not.toContain('solution');
    void a;
  });

  it('lines: wrong ignored (no write), solved = finished to everyone at once with server ms; leave, reload, end', async () => {
    const w = await load();
    const { a, b, c, code, all } = await three(w, 12);
    const trail = await toGo(w, code);
    const goAt = trail.goAt!;
    const solution = [...trail.puzzle!.solution];
    const st = ctxOf(w, code).storage;
    // wrong / incomplete / malformed: no write, no message
    const writes = st.writes;
    const counts = all.map((r) => raw(r).length);
    for (const line of [[...solution].reverse(), solution.slice(0, 10), [0, 0], 'x', [99]])
      await send(w, code, 1, { t: 'line', line });
    expect(st.writes).toBe(writes);
    expect(all.map((r) => raw(r).length)).toEqual(counts);
    // A solves after 61.5 s of server time
    vi.setSystemTime(goAt + 61_500);
    await send(w, code, 1, { t: 'line', line: solution });
    for (const r of all) {
      const m = lastState(r);
      expect(m.ev).toEqual({ k: 'finished', seat: 1, ms: 61_500 });
      expect((m.s!.seats as { race: unknown }[])[0].race).toEqual({
        state: 'finished',
        ms: 61_500,
      });
    }
    expect(lastState(a).s!.mine).toEqual(solution);
    expect(lastState(b).s!.mine).toBeNull();
    // never another seat's line on the wire
    for (const r of [b, c])
      for (const text of raw(r)) expect(text).not.toContain(JSON.stringify(solution));
    // a second line: ignored
    const w2 = st.writes;
    await send(w, code, 1, { t: 'line', line: solution });
    expect(st.writes).toBe(w2);
    // C drops (away): still solving, the round stays open
    const cWs = seatWs(w, code, 3);
    cWs.readyState = 3;
    await w.rooms.get(code)!.room.webSocketClose(cWs as never, 1006);
    expect((lastState(a).s!.seats as { presence: string }[])[2].presence).toBe('away');
    // B leaves: left, the round goes on (C away but still solving keeps it open)
    vi.setSystemTime(goAt + 70_000);
    await send(w, code, 2, { t: 'leave' });
    expect(inner(w, code).state!.phase).toBe('playing');
    expect(lastState(a).ev).toEqual({ k: 'left', seat: 2 });
    expect((lastState(a).s!.seats as { presence: string }[])[1].presence).toBe('left');
    void c;
  });
});

describe('trail race: the full round through the Worker (reload, end, again)', () => {
  it('reload in playing gets goAt + puzzle + mine; last finisher: finished then end; again -> waiting', async () => {
    const w = await load();
    const tabs = [tab(), tab(), tab()];
    const a = await createTrail(w, 9, false, undefined, tabs[0]);
    const code = codeOf(a);
    const b = await w.call(`op=join&code=${code}&tab=${tabs[1]}`, '192.0.2.2');
    await w.call(`op=join&code=${code}&tab=${tabs[2]}`, '192.0.2.3');
    inner(w, code).rng = seeded(3);
    const trail = await toGo(w, code);
    const goAt = trail.goAt!;
    const solution = [...trail.puzzle!.solution];
    vi.setSystemTime(goAt + 5000);
    await send(w, code, 2, { t: 'line', line: solution });
    // B reloads: same seat, frozen board (puzzle + mine), goAt
    const b2 = await w.call(`op=join&code=${code}&tab=${tabs[1]}`, '192.0.2.2');
    expect(b.webSocket!.peer!.closedWith).toBe(CLOSE.replaced);
    expect(lastState(b2).s).toMatchObject({
      you: 2,
      phase: 'playing',
      goAt,
      mine: solution,
      puzzle: { size: 4, clues: trail.puzzle!.clues },
    });
    // C reloads before finishing: puzzle, no mine
    const c2 = await w.call(`op=join&code=${code}&tab=${tabs[2]}`, '192.0.2.3');
    expect(lastState(c2).s).toMatchObject({ you: 3, goAt, mine: null });
    // A then C finish: C's finished goes out first, then the end
    vi.setSystemTime(goAt + 6000);
    await send(w, code, 1, { t: 'line', line: solution });
    vi.setSystemTime(goAt + 9000);
    await send(w, code, 3, { t: 'line', line: solution });
    const tail = msgs(a).slice(-2);
    expect(tail[0].ev).toEqual({ k: 'finished', seat: 3, ms: 9000 });
    expect(tail[0].s!.phase).toBe('playing');
    expect(tail[1].ev).toEqual({ k: 'end' });
    expect(tail[1].s).toMatchObject({
      phase: 'ended',
      result: {
        times: [
          { seat: 1, state: 'finished', ms: 6000 },
          { seat: 2, state: 'finished', ms: 5000 },
          { seat: 3, state: 'finished', ms: 9000 },
        ],
      },
    });
    // the limit alarm is gone: the next one is the room's own expiry
    expect(ctxOf(w, code).storage.alarm).not.toBe(goAt + TRAIL_LIMIT_MS[9]);
    // Next game: waiting, level kept, puzzle/goAt/mine gone, result kept
    await send(w, code, 1, { t: 'again' });
    expect(lastState(a).s).toMatchObject({
      phase: 'waiting',
      settings: { level: 9 },
      goAt: null,
      puzzle: null,
      mine: null,
      result: { times: expect.any(Array) },
    });
    // a second round gets a new puzzle
    await send(w, code, 2, { t: 'again' });
    inner(w, code).rng = seeded(99);
    const next = await toGo(w, code);
    expect(next.puzzle).not.toEqual(trail.puzzle);
    expect(lastState(a).s!.result).toBeNull();
  });

  it('time limit by alarm: timeup + ended with dnf in one message', async () => {
    const w = await load();
    const { a, code } = await three(w);
    const trail = await toGo(w, code);
    vi.setSystemTime(trail.goAt! + 1000);
    await send(w, code, 2, { t: 'line', line: [...trail.puzzle!.solution] });
    vi.setSystemTime(trail.goAt! + TRAIL_LIMIT_MS[9]);
    await fireAlarm(w, code);
    const m = lastState(a);
    expect(m.ev).toEqual({ k: 'timeup' });
    expect(m.s).toMatchObject({
      phase: 'ended',
      result: {
        times: [
          { seat: 1, state: 'dnf', ms: null },
          { seat: 2, state: 'finished', ms: 1000 },
          { seat: 3, state: 'dnf', ms: null },
        ],
      },
    });
    // a line after the end: ignored
    const writes = ctxOf(w, code).storage.writes;
    await send(w, code, 1, { t: 'line', line: [...trail.puzzle!.solution] });
    expect(ctxOf(w, code).storage.writes).toBe(writes);
  });

  it('creator leaves mid-race: ended for the others, then cancelled after 2 min', async () => {
    const w = await load();
    const { b, c, code } = await three(w);
    const trail = await toGo(w, code);
    await send(w, code, 1, { t: 'leave' });
    expect(inner(w, code).state!.phase).toBe('playing');
    vi.setSystemTime(trail.goAt! + 2000);
    await send(w, code, 2, { t: 'line', line: [...trail.puzzle!.solution] });
    await send(w, code, 3, { t: 'line', line: [...trail.puzzle!.solution] });
    expect(lastState(b).s!.phase).toBe('ended');
    const at = ctxOf(w, code).storage.alarm!;
    expect(at).toBe(trail.goAt! + 2000 + 2 * 60_000);
    vi.setSystemTime(at);
    await fireAlarm(w, code);
    for (const r of [b, c]) {
      expect(msgs(r).at(-1)).toEqual({ v, t: 'cancelled' });
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.cancelled);
    }
    expect(ctxOf(w, code).storage.data.size).toBe(0);
  });

  it('2 players, one leaves mid-race: closed', async () => {
    const w = await load();
    const a = await createTrail(w, 11);
    const code = codeOf(a);
    await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.2');
    await toGo(w, code);
    await send(w, code, 2, { t: 'leave' });
    expect(lastState(a).s).toMatchObject({ phase: 'closed', puzzle: null });
  });
});

describe('AC11: exact JSON keys, nothing private on the wire', () => {
  it('trail snapshots in every phase and pexeso snapshots have exactly their keys', async () => {
    const w = await load();
    const { a, b, c, code } = await three(w);
    await toGo(w, code);
    const trailKeys = [
      'code',
      'phase',
      'you',
      'seats',
      'game',
      'settings',
      'goAt',
      'limitMs',
      'puzzle',
      'mine',
      'result',
    ];
    const all = [a, b, c].flatMap((r) => msgs(r).filter((m) => m.t === 'state'));
    expect(new Set(all.map((m) => m.s!.phase))).toEqual(
      new Set(['waiting', 'countdown', 'playing']),
    );
    for (const m of all) {
      expect(Object.keys(m).sort()).toEqual(
        m.ev ? ['ev', 'now', 's', 't', 'v'] : ['now', 's', 't', 'v'],
      );
      expect(Object.keys(m.s!)).toEqual(trailKeys);
      for (const x of m.s!.seats as Record<string, unknown>[])
        expect(Object.keys(x)).toEqual(['seat', 'look', 'presence', 'pairs', 'ready', 'race']);
      if (m.s!.puzzle)
        expect(Object.keys(m.s!.puzzle as object)).toEqual(['size', 'clues', 'walls']);
    }
    // nothing about tabs, addresses or names
    const text = [a, b, c].flatMap(raw).join('\n');
    expect(text).not.toMatch(/tab0|192\.0|203\.0|name|solution|"line"/);
    // pexeso
    const p = await w.call(`op=create&game=pexeso&size=6&set=classic&public=0&tab=${tab()}`);
    expect(Object.keys(lastState(p).s!)).toEqual([
      'code',
      'phase',
      'you',
      'seats',
      'game',
      'settings',
      'board',
      'open',
      'closing',
      'turn',
      'result',
    ]);
    expect((lastState(p).s!.seats as { race: unknown }[])[0].race).toBeNull();
  });
});

describe('lobby rows for both games', () => {
  const rows = (hub: FakeResponse) =>
    (JSON.parse(hub.webSocket!.peer!.sent.at(-1)!) as { games: Record<string, unknown>[] }).games;

  it('a public trail room is listed with game + level; a level change is pushed at once; same level = no call', async () => {
    const w = await load();
    const hub = await w.hub();
    const p = await w.call(`op=create&game=pexeso&size=10&set=pokemon&public=1&tab=${tab()}`);
    vi.setSystemTime(T0 + 1000);
    const t = await createTrail(w, 11, true, '198.51.100.4');
    const code = codeOf(t);
    expect(rows(hub)).toEqual([
      { code: codeOf(p), game: 'pexeso', settings: { size: 10, set: 'pokemon' }, players: 1 },
      { code, game: 'trail', settings: { level: 11 }, players: 1 },
    ]);
    expect(hub.webSocket!.peer!.sent.at(-1)).toContain(
      `{"code":"${code}","game":"trail","settings":{"level":11},"players":1}`,
    );
    await send(w, code, 1, { t: 'settings', settings: { level: 12 } });
    expect(rows(hub)[1]).toEqual({ code, game: 'trail', settings: { level: 12 }, players: 1 });
    const stored = (w.lobby.ctx.storage.data.get('g') as LobbyEntry[]).find(
      (e) => e.code === code,
    )!;
    expect(stored).toEqual({
      code,
      kind: { game: 'trail', settings: { level: 12 } },
      since: T0 + 1000,
      players: 1,
      listed: true,
    });
    const calls = w.lobbyCalls.length;
    const pushes = hub.webSocket!.peer!.sent.length;
    await send(w, code, 1, { t: 'settings', settings: { level: 12 } });
    expect(w.lobbyCalls.length).toBe(calls);
    expect(hub.webSocket!.peer!.sent.length).toBe(pushes);
    // a join pushes players; Start removes the row
    await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.9');
    expect(rows(hub)[1]).toEqual({ code, game: 'trail', settings: { level: 12 }, players: 2 });
    await send(w, code, 1, { t: 'start' });
    expect(rows(hub).map((g) => g.code)).toEqual([codeOf(p)]);
  });

  it('Next game relists a public trail room with its level', async () => {
    const w = await load();
    const hub = await w.hub();
    const t = await createTrail(w, 10, true, '198.51.100.5');
    const code = codeOf(t);
    await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.9');
    const trail = await toGo(w, code);
    for (const seat of [1, 2])
      await send(w, code, seat, { t: 'line', line: [...trail.puzzle!.solution] });
    expect(rows(hub)).toEqual([]);
    await send(w, code, 1, { t: 'again' });
    expect(rows(hub)).toEqual([{ code, game: 'trail', settings: { level: 10 }, players: 2 }]);
  });
});

describe('stored v5 room after the deploy', () => {
  it('is deleted cleanly on wake: its sockets get version + 4003, storage and alarm wiped', async () => {
    const w = await load();
    const { a, b, code } = await three(w);
    const ctx = ctxOf(w, code);
    const s = ctx.storage.data.get('s') as Record<string, unknown>;
    const { kind: _k, trail: _t, ...rest } = s;
    ctx.storage.data.set('s', { ...rest, v: 5 }); // a v5-shaped room
    ctx.storage.alarm = T0 + 60_000;
    await w.restartRoom(code, true); // a wake-up that keeps the hibernated sockets
    for (const r of [a, b]) {
      expect(msgs(r).at(-1)).toEqual({ v, t: 'version' });
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.version);
    }
    expect(ctx.storage.data.size).toBe(0);
    expect(ctx.storage.alarm).toBeNull();
    // a later join finds no game
    expect(firstMsg(await w.call(`op=join&code=${code}&tab=${tab()}`))).toBe('no-game');
  });
});

describe('SCRUM-456: stored v6 rooms after the protocol 7 deploy', () => {
  const rows = (hub: FakeResponse) =>
    (JSON.parse(hub.webSocket!.peer!.sent.at(-1)!) as { games: Record<string, unknown>[] }).games;

  it('a v6 trail room (level in trail, no settings) is deleted cleanly on wake: version + 4003, storage and alarm wiped', async () => {
    const w = await load();
    const { a, b, c, code } = await three(w, 11);
    const ctx = ctxOf(w, code);
    const s = ctx.storage.data.get('s') as Record<string, unknown>;
    const { settings: _s, ...rest } = s;
    const trail = { ...(s.trail as Record<string, unknown>), level: 11 };
    ctx.storage.data.set('s', { ...rest, v: 6, size: 6, set: 'classic', trail }); // v6 shape
    ctx.storage.alarm = T0 + 60_000;
    await w.restartRoom(code, true);
    for (const r of [a, b, c]) {
      expect(msgs(r).at(-1)).toEqual({ v, t: 'version' });
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.version);
    }
    expect(ctx.storage.data.size).toBe(0);
    expect(ctx.storage.alarm).toBeNull();
    expect(firstMsg(await w.call(`op=join&code=${code}&tab=${tab()}`))).toBe('no-game');
  });

  it('a listed v6 pexeso room: deleted on wake, its lobby row is removed, its Guard place freed', async () => {
    const w = await load();
    const hub = await w.hub();
    const ip = '198.51.100.66';
    const p = await w.call(`op=create&game=pexeso&size=10&set=pokemon&public=1&tab=${tab()}`, ip);
    const code = codeOf(p);
    expect(rows(hub)).toEqual([
      { code, game: 'pexeso', settings: { size: 10, set: 'pokemon' }, players: 1 },
    ]);
    const ctx = ctxOf(w, code);
    const s = ctx.storage.data.get('s') as Record<string, unknown>;
    const { settings: _s, ...rest } = s;
    ctx.storage.data.set('s', { ...rest, v: 6, size: 10, set: 'pokemon' });
    await w.restartRoom(code, true);
    expect(msgs(p).at(-1)).toEqual({ v, t: 'version' });
    expect(p.webSocket!.peer!.closedWith).toBe(CLOSE.version);
    expect(ctx.storage.data.size).toBe(0);
    expect(rows(hub)).toEqual([]);
    expect(w.lobbyCalls).toContain('remove');
  });
});

describe('local e2e time limit (never on a deployed server)', () => {
  it('only with the no-limits switch from loopback; a valid value only', async () => {
    expect(localTrailLimit('20000')).toBe(20_000);
    for (const bad of [
      undefined,
      '',
      '999',
      '0',
      '-5',
      '1e4',
      '20000.5',
      ' 20000',
      '600001',
      '0020000',
    ])
      expect(localTrailLimit(bad), String(bad)).toBeNull();
    const w = await load();
    const env = w.env as unknown as Record<string, string>;
    env.ROOMS_LOCAL_TRAIL_LIMIT_MS = '20000';
    // var without the switch: real limit
    let r = await createTrail(w, 9, false, '127.0.0.1');
    expect(lastState(r).s!.limitMs).toBe(TRAIL_LIMIT_MS[9]);
    env.ROOMS_LOCAL_NO_LIMITS = '1';
    // switch + var, but not loopback: real limit
    r = await createTrail(w, 9, false, '203.0.113.50');
    expect(lastState(r).s!.limitMs).toBe(TRAIL_LIMIT_MS[9]);
    // switch + var + loopback: the short limit
    r = await createTrail(w, 12, false, '127.0.0.1');
    expect(lastState(r).s!.limitMs).toBe(20_000);
    // live env: never
    env.ROOMS_ENV = 'live';
    const live = (await w.mod.default.fetch(
      new Request(
        `https://rooms.test/ws?v=${v}&op=create&game=trail&level=9&public=0&tab=${tab()}`,
        {
          headers: {
            Upgrade: 'websocket',
            Origin: 'https://bearmatics.pro22.workers.dev',
            'CF-Connecting-IP': '127.0.0.1',
          },
        },
      ),
      w.env as never,
    )) as unknown as FakeResponse;
    expect(lastState(live).s!.limitMs).toBe(TRAIL_LIMIT_MS[9]);
  });

  it('a browser cannot set the limit: an unknown `limit` key is not forwarded (real limit)', async () => {
    const w = await load();
    const r = await w.call(`op=create&game=trail&level=9&public=0&limit=1000&tab=${tab()}`);
    expect(firstMsg(r)).toBe('state');
    expect(lastState(r).s!.limitMs).toBe(TRAIL_LIMIT_MS[9]);
  });
});

describe('SCRUM-444 server review fixes', () => {
  const rows = (hub: FakeResponse) =>
    (JSON.parse(hub.webSocket!.peer!.sent.at(-1)!) as { games: Record<string, unknown>[] }).games;
  /** Move the clock to `to`, firing every Room alarm due on the way at its own time. */
  async function runUntil(w: W, code: string, to: number) {
    const st = ctxOf(w, code).storage;
    for (let n = 0; n < 20 && st.alarm !== null && st.alarm <= to; n++) {
      vi.setSystemTime(st.alarm);
      await fireAlarm(w, code);
    }
    vi.setSystemTime(to);
  }

  it('#1 level spam: 20 toggles in 1 s = at most 2 Lobby calls/writes and 3 Room writes; the hub has the last level within 2 s', async () => {
    const w = await load();
    const hub = await w.hub();
    const t = await createTrail(w, 9, true, '198.51.100.4');
    const code = codeOf(t);
    expect(rows(hub)).toEqual([{ code, game: 'trail', settings: { level: 9 }, players: 1 }]);
    const st = ctxOf(w, code).storage;
    const lobbySt = w.lobby.ctx.storage;
    const base = {
      room: st.writes,
      lobby: lobbySt.writes,
      calls: w.lobbyCalls.length,
      pushes: hub.webSocket!.peer!.sent.length,
    };
    const T1 = T0 + 5000;
    // 20 messages within 1 s (50 ms apart), alternating 10 / 11
    for (let k = 0; k < 20; k++) {
      await runUntil(w, code, T1 + k * 50);
      await send(w, code, 1, { t: 'settings', settings: { level: k % 2 ? 11 : 10 } });
    }
    const final = (inner(w, code).state!.settings as { level: number }).level;
    expect(final).toBe(11); // accepted: 10 at +0 ms, 11 at +550 ms (the rest < 500 ms after)
    expect(st.writes - base.room).toBeLessThanOrEqual(3); // 2 state puts + 1 held-back alarm
    expect(w.lobbyCalls.length - base.calls).toBe(1); // the first change goes at once
    // the held-back Lobby call runs by the Room alarm, 1 s after the first one
    await runUntil(w, code, T1 + 2000);
    const calls = w.lobbyCalls.slice(base.calls);
    expect(calls).toEqual(['update', 'update']);
    expect(lobbySt.writes - base.lobby).toBeLessThanOrEqual(2);
    expect(hub.webSocket!.peer!.sent.length - base.pushes).toBeLessThanOrEqual(2);
    expect(rows(hub)).toEqual([{ code, game: 'trail', settings: { level: 11 }, players: 1 }]);
    // the room's own expiry alarm is back (one write when the held-back sync ran)
    expect(st.alarm).toBe(T0 + ROOM_WAIT_MS);
    expect(st.writes - base.room).toBeLessThanOrEqual(4);
    // every player saw every accepted change at once
    const levels = msgs(t)
      .filter((m) => (m.ev as { k?: string } | undefined)?.k === 'settings')
      .map((m) => (m.ev as { settings: { level: number } }).settings.level);
    expect(levels).toEqual([10, 11]);
  });

  it('#1 a child tapping L9 -> L12 600 ms apart: every tap accepted, the hub follows within 2 s', async () => {
    const w = await load();
    const hub = await w.hub();
    const t = await createTrail(w, 9, true, '198.51.100.4');
    const code = codeOf(t);
    const T1 = T0 + 5000;
    const seenAt: Record<number, number> = {};
    for (const [k, level] of [10, 11, 12].entries()) {
      await runUntil(w, code, T1 + k * 600);
      await send(w, code, 1, { t: 'settings', settings: { level } });
      expect(lastState(t).ev).toEqual({ k: 'settings', settings: { level } });
      for (let ms = 0; ms <= 2000 && seenAt[level] === undefined; ms += 50) {
        await runUntil(w, code, T1 + k * 600 + ms);
        if ((rows(hub)[0]?.settings as { level?: number } | undefined)?.level === level)
          seenAt[level] = ms;
      }
    }
    expect(Object.keys(seenAt).map(Number)).toEqual([10, 11, 12]);
    for (const ms of Object.values(seenAt)) expect(ms).toBeLessThanOrEqual(2000);
    expect(rows(hub)).toEqual([{ code, game: 'trail', settings: { level: 12 }, players: 1 }]);
    // a join still goes to the Lobby at once
    await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.9');
    expect(rows(hub)[0]).toMatchObject({ settings: { level: 12 }, players: 2 });
  });

  it('#2 a go alarm that never ran: a later ping runs the go once (goAt = real go time), the late alarm adds nothing', async () => {
    const w = await load();
    const { a, b, code, all } = await three(w);
    await send(w, code, 1, { t: 'start' });
    const planned = inner(w, code).state!.trail!.goAt!;
    ctxOf(w, code).storage.alarm = null; // every retry failed: nothing wakes the room
    vi.setSystemTime(planned + TRAIL_GO_LATE_MS - 1);
    await send(w, code, 2, { t: 'ping', c: 1 });
    expect(inner(w, code).state!.phase).toBe('countdown');
    const at = planned + TRAIL_GO_LATE_MS + 500;
    vi.setSystemTime(at);
    await send(w, code, 2, { t: 'ping', c: 2 });
    expect(msgs(b).at(-1)).toMatchObject({ t: 'pong', c: 2 });
    const trail = inner(w, code).state!.trail!;
    expect(inner(w, code).state!.phase).toBe('playing');
    expect(trail.goAt).toBe(at);
    for (const r of all) {
      expect(lastState(r)).toMatchObject({ ev: { k: 'go' }, s: { phase: 'playing', goAt: at } });
    }
    expect(ctxOf(w, code).storage.alarm).toBe(at + TRAIL_LIMIT_MS[9]);
    // the old alarm fires late after all: no second go, same puzzle
    const puzzle = structuredClone(trail.puzzle);
    const sent = all.map((r) => raw(r).length);
    vi.setSystemTime(at + 100);
    await fireAlarm(w, code);
    expect(inner(w, code).state!.trail!.puzzle).toEqual(puzzle);
    expect(all.map((r) => raw(r).length)).toEqual(sent);
    const gos = msgs(a).filter((m) => (m.ev as { k?: string } | undefined)?.k === 'go');
    expect(gos).toHaveLength(1);
  });

  it('#2 a reconnect into a stuck countdown runs the go before its snapshot', async () => {
    const w = await load();
    const tabs = [tab(), tab()];
    const a = await createTrail(w, 9, false, undefined, tabs[0]);
    const code = codeOf(a);
    await w.call(`op=join&code=${code}&tab=${tabs[1]}`, '192.0.2.2');
    await send(w, code, 1, { t: 'start' });
    const planned = inner(w, code).state!.trail!.goAt!;
    ctxOf(w, code).storage.alarm = null;
    const at = planned + 60_000;
    vi.setSystemTime(at);
    const b2 = await w.call(`op=join&code=${code}&tab=${tabs[1]}`, '192.0.2.2');
    expect(lastState(b2).s).toMatchObject({ phase: 'playing', goAt: at, you: 2 });
    expect(lastState(b2).s!.puzzle).not.toBeNull();
    expect(lastState(a).s).toMatchObject({ phase: 'playing', goAt: at });
    expect(msgs(a).some((m) => (m.ev as { k?: string } | undefined)?.k === 'go')).toBe(true);
  });

  it('#4 one late alarm: away -> left and go; the others get left first, then go', async () => {
    const w = await load();
    const { a, c, code } = await three(w);
    const cWs = seatWs(w, code, 3);
    cWs.readyState = 3;
    await w.rooms.get(code)!.room.webSocketClose(cWs as never, 1006);
    vi.setSystemTime(T0 + ROOM_AWAY_MS - TRAIL_COUNTDOWN_MS - 10);
    await send(w, code, 1, { t: 'start' });
    vi.setSystemTime(T0 + ROOM_AWAY_MS); // the go alarm runs late: seat 3's 10 min are over too
    await fireAlarm(w, code);
    const tail = msgs(a).slice(-2);
    expect(tail[0]).toMatchObject({
      ev: { k: 'left', seat: 3 },
      s: { phase: 'countdown', puzzle: null },
    });
    expect(tail[1]).toMatchObject({ ev: { k: 'go' }, s: { phase: 'playing' } });
    void c;
  });
});
