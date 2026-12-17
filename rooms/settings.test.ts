// SCRUM-456 (protocol 7): the ONE server settings rule, run for EVERY game from one table,
// through the Worker and the Room/Lobby Durable Objects (fake Cloudflare parts; stubs await a
// tick so parallel calls interleave). Ignored changes are checked on the storage stub (no
// write) and on the raw strings every browser received (no broadcast, no reply). Also: Start
// uses the CURRENT settings, Play again / Next game keeps them, the lobby row follows a change
// (at most one row update per second), a listed join after a change gets the new settings, the
// exact JSON keys of snapshots, events and lobby rows.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ROOM_SETTINGS,
  ROOMS_PROTOCOL_VERSION,
  SNAPSHOT_KEYS,
  TRAIL_COUNTDOWN_MS,
  TRAIL_LIMIT_MS,
  settingsValid,
  type RoomGame,
  type RoomSettings,
} from '../shared/roomsProtocol';
import { SET_PICTURES, type PexesoGame } from '../src/logic/pexeso';
import type { TrailPuzzle } from '../src/logic/numberTrail';
import { ROOM_SETTINGS_SYNC_MS } from './lobby';
import { createRoom, connect, ROOM_SETTINGS_GAP_MS, setSettings, type RoomState } from './room';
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
  state: (RoomState & { game: PexesoGame | null }) | null;
  rng: () => number;
  alarm(): Promise<void>;
};
type Msg = { t: string; s?: Record<string, unknown>; ev?: Record<string, unknown>; now?: number };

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

/** One row per game: its create address, a start value, two other valid values, and junk. */
type Row = Readonly<{
  game: RoomGame;
  create: string;
  start: RoomSettings;
  change: RoomSettings;
  change2: RoomSettings;
  invalid: readonly unknown[];
  extra: unknown;
  missing: unknown;
  other: RoomSettings;
}>;
const TABLE: readonly Row[] = [
  {
    game: 'pexeso',
    create: 'game=pexeso&size=10&set=pokemon',
    start: { size: 10, set: 'pokemon' },
    change: { size: 15, set: 'classic' },
    change2: { size: 6, set: 'classic' },
    invalid: [
      { size: 7, set: 'classic' },
      { size: '15', set: 'classic' },
      { size: 15, set: 'Classic' },
      { size: 15, set: 'dinos' },
      { size: 15, set: null },
    ],
    extra: { size: 15, set: 'classic', level: 9 },
    missing: { size: 15 },
    other: { level: 11 },
  },
  {
    game: 'trail',
    create: 'game=trail&level=9',
    start: { level: 9 },
    change: { level: 11 },
    change2: { level: 10 },
    invalid: [{ level: 13 }, { level: 8 }, { level: '11' }, { level: 9.5 }, { level: null }],
    extra: { level: 11, size: 6 },
    missing: { size: 6, set: 'classic' }, // `level` missing (and other keys instead)
    other: { size: 15, set: 'classic' },
  },
];

const inner = (w: W, code: string) => w.rooms.get(code)!.room as unknown as Inner;
const ctxOf = (w: W, code: string) => w.rooms.get(code)!.ctx;
const seatWs = (w: W, code: string, seat: number) =>
  ctxOf(w, code).sockets.filter((s) => s.tags.includes(`s${seat}`) && s.readyState === 1)[0];
/** A message from `seat` 60 ms after the last one (below the 20/s socket limit). */
async function send(w: W, code: string, seat: number, m: object) {
  vi.setSystemTime(Date.now() + 60);
  await w.rooms
    .get(code)!
    .room.webSocketMessage(seatWs(w, code, seat) as never, JSON.stringify({ v, ...m }));
}
/** Raw strings a browser received. */
const raw = (r: FakeResponse) => r.webSocket!.peer!.sent;
const msgs = (r: FakeResponse) => r.webSocket!.got as unknown as Msg[];
const lastState = (r: FakeResponse) =>
  msgs(r)
    .filter((m) => m.t === 'state')
    .at(-1)!;
async function fireAlarm(w: W, code: string) {
  ctxOf(w, code).storage.alarm = null;
  await inner(w, code).alarm();
}
/** Fire every alarm due until `to`, then set the clock to `to`. */
async function runUntil(w: W, code: string, to: number) {
  const st = ctxOf(w, code).storage;
  for (let n = 0; n < 20 && st.alarm !== null && st.alarm <= to; n++) {
    vi.setSystemTime(st.alarm);
    await fireAlarm(w, code);
  }
  vi.setSystemTime(to);
}

/** A room of `row.game` with `n` seats (creator + joins), public or private. */
async function room(w: W, row: Row, n: number, pub = false) {
  const a = await w.call(`op=create&${row.create}&public=${pub ? 1 : 0}&tab=${tab()}`);
  expect(firstMsg(a)).toBe('state');
  const code = codeOf(a);
  const all = [a];
  for (let k = 1; k < n; k++)
    all.push(await w.call(`op=join&code=${code}&tab=${tab()}`, `192.0.2.${k + 1}`));
  inner(w, code).rng = seeded(7);
  return { code, all };
}

/** Pexeso: play the board to the end (pairs found by the seat on turn). */
async function playPexeso(w: W, code: string) {
  for (let guard = 0; inner(w, code).state!.phase === 'playing' && guard < 100; guard++) {
    const g = inner(w, code).state!.game!;
    const i = g.found.findIndex((f) => !f);
    const j = g.cards.findIndex((p, k) => k !== i && p === g.cards[i]);
    for (const k of [i, j]) await send(w, code, inner(w, code).state!.turn, { t: 'flip', i: k });
  }
}

/** Start; Trail: the countdown runs out (go alarm). */
async function startGame(w: W, code: string) {
  await send(w, code, 1, { t: 'start' });
  if (inner(w, code).state!.phase === 'countdown') {
    vi.setSystemTime(Date.now() + TRAIL_COUNTDOWN_MS);
    await fireAlarm(w, code);
  }
  expect(inner(w, code).state!.phase).toBe('playing');
}

/** Everything a change could touch: storage writes, raw strings sent, Lobby calls. */
function marks(w: W, code: string, all: readonly FakeResponse[]) {
  return {
    writes: ctxOf(w, code).storage.writes,
    sent: all.map((r) => raw(r).length),
    lobby: w.lobbyCalls.length,
    settings: structuredClone(inner(w, code).state!.settings),
  };
}

describe.each(TABLE)('the settings rule ($game)', (row) => {
  it('pure rule: seat 1 + waiting + valid + different + gap = accepted; everything else = the same state object', () => {
    const kind = { game: row.game, settings: row.start } as Parameters<typeof createRoom>[1];
    let s = createRoom('1234', kind, 'tabaaaaaaaaaaaa1', T0);
    for (const [k, t] of [
      'tabaaaaaaaaaaaa1',
      'tabbbbbbbbbbbbb2',
      'tabccccccccccccc3',
      'tabdddddddddddd4',
    ].entries())
      s = connect(s, (k + 1) as 1 | 2 | 3 | 4, t).state!;
    const ok = setSettings(s, 1, row.change, T0);
    expect(ok.changed).toBe(true);
    expect(ok.state!.settings).toEqual(row.change);
    expect(ok.state!.settingsAt).toBe(T0);
    expect(ok.ev).toEqual({ k: 'settings', settings: row.change });
    for (const bad of [
      setSettings(s, 2, row.change, T0),
      setSettings(s, 3, row.change, T0),
      setSettings(s, 4, row.change, T0),
      ...row.invalid.map((x) => setSettings(s, 1, x, T0)),
      setSettings(s, 1, row.extra, T0),
      setSettings(s, 1, row.missing, T0),
      setSettings(s, 1, row.other, T0),
      setSettings(s, 1, {}, T0),
      setSettings(s, 1, null, T0),
      setSettings(s, 1, row.start, T0), // the same value
      setSettings(s, 1, { ...row.start }, T0),
      setSettings(ok.state!, 1, row.change2, T0 + ROOM_SETTINGS_GAP_MS - 1), // too soon
      ...(['countdown', 'playing', 'ended', 'closed'] as const).map((phase) =>
        setSettings({ ...s, phase }, 1, row.change, T0),
      ),
    ]) {
      expect(bad.changed).toBe(false);
      expect(bad.ev).toBeUndefined();
    }
    expect(setSettings(s, 1, row.start, T0).state).toBe(s);
    // exactly at the gap: accepted
    expect(setSettings(ok.state!, 1, row.change2, T0 + ROOM_SETTINGS_GAP_MS).changed).toBe(true);
    // what is stored is a fresh copy with exactly the game keys
    expect(Object.keys(ok.state!.settings)).toEqual(ROOM_SETTINGS[row.game].keys);
  });

  it('accepted from seat 1 in the waiting room: every seat gets the event + snapshot at once; stored; ready unchanged', async () => {
    const w = await load();
    const { code, all } = await room(w, row, 4);
    const before = marks(w, code, all);
    const ready = inner(w, code).state!.seats.map((x) => x?.ready);
    await send(w, code, 1, { t: 'settings', settings: row.change });
    for (const r of all) {
      expect(raw(r).length).toBe(before.sent[all.indexOf(r)] + 1);
      const m = lastState(r);
      expect(m.ev).toEqual({ k: 'settings', settings: row.change });
      expect(m.s!.settings).toEqual(row.change);
      expect(m.s!.phase).toBe('waiting');
      // the raw event: exactly k + settings with the game keys in wire order
      expect(raw(r).at(-1)).toContain(
        `"ev":{"k":"settings","settings":${JSON.stringify(row.change)}}`,
      );
    }
    expect((ctxOf(w, code).storage.data.get('s') as RoomState).settings).toEqual(row.change);
    expect(ctxOf(w, code).storage.writes).toBeGreaterThan(before.writes);
    expect(inner(w, code).state!.seats.map((x) => x?.ready)).toEqual(ready);
    // a private room: the Lobby is not told anything
    expect(w.lobbyCalls.length).toBe(before.lobby);
  });

  it('ignored: seats 2-4, invalid value, extra key, missing key, other game, same value, < 500 ms: no write, no broadcast, no reply', async () => {
    const w = await load();
    const { code, all } = await room(w, row, 4);
    const check = async (seat: number, settings: unknown, why: string) => {
      const before = marks(w, code, all);
      await send(w, code, seat, { t: 'settings', settings });
      const after = marks(w, code, all);
      expect(after, why).toEqual(before);
      expect(inner(w, code).state!.settings, why).toEqual(before.settings);
    };
    for (const seat of [2, 3, 4]) await check(seat, row.change, `seat ${seat}`);
    for (const x of row.invalid) await check(1, x, `invalid ${JSON.stringify(x)}`);
    await check(1, row.extra, 'extra key');
    await check(1, row.missing, 'missing key');
    await check(1, row.other, 'other game');
    await check(1, row.start, 'same value');
    // shape junk (dropped by the parser already)
    await check(1, {}, 'empty');
    await check(1, [1], 'array');
    // accepted, then a second change < 500 ms later is ignored; at >= 500 ms it counts
    const t1 = Date.now() + 60;
    await send(w, code, 1, { t: 'settings', settings: row.change });
    expect(Date.now()).toBe(t1);
    expect(inner(w, code).state!.settings).toEqual(row.change);
    vi.setSystemTime(t1 + ROOM_SETTINGS_GAP_MS - 61);
    await check(1, row.change2, 'too soon (499 ms)');
    vi.setSystemTime(t1 + ROOM_SETTINGS_GAP_MS - 60);
    await send(w, code, 1, { t: 'settings', settings: row.change2 });
    expect(inner(w, code).state!.settings).toEqual(row.change2);
    // a v6 level message is junk now (no reply, nothing changes)
    const before = marks(w, code, all);
    await send(w, code, 1, { t: 'level', level: 12 });
    expect(marks(w, code, all)).toEqual(before);
  });

  it('ignored outside the waiting room (countdown, playing, ended, closed)', async () => {
    const phases: string[] = [];
    // countdown (trail only) and playing
    {
      const w = await load();
      const { code, all } = await room(w, row, 2);
      await send(w, code, 1, { t: 'start' });
      const check = async () => {
        phases.push(inner(w, code).state!.phase);
        const before = marks(w, code, all);
        await send(w, code, 1, { t: 'settings', settings: row.change });
        expect(marks(w, code, all), inner(w, code).state!.phase).toEqual(before);
      };
      if (inner(w, code).state!.phase === 'countdown') {
        await check();
        vi.setSystemTime(Date.now() + TRAIL_COUNTDOWN_MS);
        await fireAlarm(w, code);
      }
      await check();
    }
    // ended
    {
      const w = await load();
      const { code, all } = await room(w, row, 2);
      await playRoundFrom(w, code, 2, true);
      phases.push(inner(w, code).state!.phase);
      const before = marks(w, code, all);
      await send(w, code, 1, { t: 'settings', settings: row.change });
      expect(marks(w, code, all)).toEqual(before);
    }
    // closed (the only other player left mid-game)
    {
      const w = await load();
      const { code, all } = await room(w, row, 2);
      await startGame(w, code);
      await send(w, code, 2, { t: 'leave' });
      phases.push(inner(w, code).state!.phase);
      const before = marks(w, code, [all[0]]);
      await send(w, code, 1, { t: 'settings', settings: row.change });
      expect(marks(w, code, [all[0]])).toEqual(before);
    }
    expect(phases).toEqual(
      row.game === 'trail'
        ? ['countdown', 'playing', 'ended', 'closed']
        : ['playing', 'ended', 'closed'],
    );
  });

  it('Start uses the CURRENT settings; Play again / Next game keeps them; a change there; the next Start uses the new ones', async () => {
    const w = await load();
    const { code, all } = await room(w, row, 3);
    await send(w, code, 1, { t: 'settings', settings: row.change });
    vi.setSystemTime(Date.now() + ROOM_SETTINGS_GAP_MS);
    await startGame(w, code);
    expectDealtWith(inner(w, code).state!, row.change);
    for (const r of all) expect(lastState(r).s!.settings).toEqual(row.change);
    await playRoundFrom(w, code, 3);
    // Play again (creator first, then seat 2): waiting with the same settings
    await send(w, code, 1, { t: 'again' });
    await send(w, code, 2, { t: 'again' });
    expect(inner(w, code).state!.phase).toBe('waiting');
    for (const r of all) expect(lastState(r).s!.settings).toEqual(row.change);
    // seat 3 did not press Play again: still not ready after a change
    await send(w, code, 1, { t: 'settings', settings: row.change2 });
    expect(inner(w, code).state!.seats.map((x) => x?.ready)).toEqual([
      true,
      true,
      false,
      undefined,
    ]);
    for (const r of all) expect(lastState(r).ev).toEqual({ k: 'settings', settings: row.change2 });
    vi.setSystemTime(Date.now() + ROOM_SETTINGS_GAP_MS);
    await startGame(w, code);
    expectDealtWith(inner(w, code).state!, row.change2);
    // during and after the game the snapshot says the values it was started with
    await playRoundFrom(w, code, 2);
    for (const r of all.slice(0, 2)) expect(lastState(r).s!.settings).toEqual(row.change2);
  });

  it('public room: the lobby row follows a change (first at once, then at most one row update per second)', async () => {
    const w = await load();
    const hub = await w.hub();
    const { code, all } = await room(w, row, 2, true);
    const rows = () => (JSON.parse(raw(hub).at(-1)!) as { games: Record<string, unknown>[] }).games;
    expect(rows()).toEqual([{ code, game: row.game, settings: row.start, players: 2 }]);
    const pushes = raw(hub).length;
    const calls = w.lobbyCalls.length;
    const t1 = Date.now() + 60;
    await send(w, code, 1, { t: 'settings', settings: row.change });
    // the first change reaches the hub at once
    expect(rows()).toEqual([{ code, game: row.game, settings: row.change, players: 2 }]);
    expect(raw(hub).at(-1)).toBe(
      `{"v":${v},"t":"lobby","games":[{"code":"${code}","game":"${row.game}","settings":${JSON.stringify(row.change)},"players":2}]}`,
    );
    // a second change 600 ms later: every seat sees it at once, the row waits for the 1 s
    await runUntil(w, code, t1 + 600 - 60);
    await send(w, code, 1, { t: 'settings', settings: row.change2 });
    for (const r of all) expect(lastState(r).s!.settings).toEqual(row.change2);
    expect(rows()[0].settings).toEqual(row.change);
    await runUntil(w, code, t1 + ROOM_SETTINGS_SYNC_MS - 1);
    expect(rows()[0].settings).toEqual(row.change);
    await runUntil(w, code, t1 + ROOM_SETTINGS_SYNC_MS);
    expect(rows()[0].settings).toEqual(row.change2);
    expect(raw(hub).length - pushes).toBe(2);
    expect(w.lobbyCalls.slice(calls)).toEqual(['update', 'update']);
    // the Lobby keeps the row as game + settings only
    const stored = w.lobby.ctx.storage.data.get('g') as Record<string, unknown>[];
    expect(stored[0].kind).toEqual({ game: row.game, settings: row.change2 });
  });

  it('rv-server #1: a held-back row update survives a Room restart (sockets kept) before the 1 s alarm', async () => {
    const w = await load();
    const hub = await w.hub();
    const { code, all } = await room(w, row, 2, true);
    const rows = () => (JSON.parse(raw(hub).at(-1)!) as { games: Record<string, unknown>[] }).games;
    const t1 = Date.now() + 60;
    await send(w, code, 1, { t: 'settings', settings: row.change });
    expect(rows()[0].settings).toEqual(row.change);
    await runUntil(w, code, t1 + 600 - 60);
    await send(w, code, 1, { t: 'settings', settings: row.change2 });
    expect(rows()[0].settings).toEqual(row.change); // held back
    // eviction / runtime restart: memory gone, storage and sockets kept
    await w.restartRoom(code, true);
    await runUntil(w, code, Date.now() + 60_000);
    expect(rows()[0].settings).toEqual(row.change2);
    for (const r of all) expect(lastState(r).s!.settings).toEqual(row.change2);
  });

  it('rv-server #1: after a restart with nothing pending, the one re-sent row update costs the Lobby no write and no push', async () => {
    const w = await load();
    const hub = await w.hub();
    const { code } = await room(w, row, 2, true);
    await w.restartRoom(code, true);
    const pushes = raw(hub).length;
    const calls = w.lobbyCalls.length;
    const lobbyWrites = w.lobby.ctx.storage.writes;
    // the first event after the restart (here: the Room's own sync) tells the Lobby once
    const r = inner(w, code) as unknown as { syncLobby(): Promise<void> };
    await r.syncLobby();
    expect(w.lobbyCalls.slice(calls)).toEqual(['update']);
    expect(w.lobby.ctx.storage.writes).toBe(lobbyWrites);
    expect(raw(hub).length).toBe(pushes);
    // then nothing more (the Room knows what the Lobby has again)
    await r.syncLobby();
    expect(w.lobbyCalls.length).toBe(calls + 1);
  });

  it('a listed join tapped on a just-changed row lands in the room with its current settings', async () => {
    const w = await load();
    const hub = await w.hub();
    const { code } = await room(w, row, 1, true);
    // the hub still shows the start value; the creator changes twice (the second one held back)
    await send(w, code, 1, { t: 'settings', settings: row.change });
    vi.setSystemTime(Date.now() + ROOM_SETTINGS_GAP_MS);
    await send(w, code, 1, { t: 'settings', settings: row.change2 });
    const listed = (JSON.parse(raw(hub).at(-1)!) as { games: { settings: unknown }[] }).games;
    expect(listed[0].settings).toEqual(row.change); // the row is behind
    const j = await w.call(`op=join&code=${code}&tab=${tab()}&from=list`, '192.0.2.77');
    expect(firstMsg(j)).toBe('state');
    expect(msgs(j)[0].s!.settings).toEqual(row.change2);
    expect(msgs(j)[0].s!.you).toBe(2);
  });

  it('exact JSON keys of the snapshot (settings in the game key order) in every phase; nothing new sent', async () => {
    const w = await load();
    const { code, all } = await room(w, row, 2);
    await send(w, code, 1, { t: 'settings', settings: row.change });
    await playRoundFrom(w, code, 2, true);
    const states = all.flatMap((r) => msgs(r).filter((m) => m.t === 'state'));
    expect(new Set(states.map((m) => m.s!.phase)).size).toBeGreaterThanOrEqual(3);
    for (const m of states) {
      expect(Object.keys(m.s!)).toEqual(SNAPSHOT_KEYS[row.game]);
      expect(Object.keys(m.s!.settings as object)).toEqual(ROOM_SETTINGS[row.game].keys);
      expect(settingsValid(row.game, m.s!.settings)).toBe(true);
      expect(m.s).not.toHaveProperty('size');
      expect(m.s).not.toHaveProperty('set');
      expect(m.s).not.toHaveProperty('level');
      if (m.ev?.k === 'settings') expect(Object.keys(m.ev)).toEqual(['k', 'settings']);
    }
    // the settings keys appear only inside `settings` (raw strings)
    for (const r of all)
      for (const text of raw(r).filter((x) => x.includes('"t":"state"')))
        for (const k of ROOM_SETTINGS[row.game].keys)
          expect(text.split(`"${k}":`).length - 1).toBe(
            (text.match(/"settings":\{/g) ?? []).length +
              (k === 'size' ? countPuzzleSize(text) : 0),
          );
  });
});

/** A trail snapshot's puzzle also has a `size` key (the board size): count those. */
const countPuzzleSize = (text: string) => (text.match(/"puzzle":\{"size":/g) ?? []).length;

/** Start (if waiting) and play to the end. */
async function playRoundFrom(w: W, code: string, seats: number, startFirst = false) {
  if (startFirst) {
    vi.setSystemTime(Date.now() + ROOM_SETTINGS_GAP_MS);
    await startGame(w, code);
  }
  const s = inner(w, code).state!;
  if (s.kind === 'trail') {
    const solution = [...(s.trail!.puzzle as TrailPuzzle).solution];
    for (let seat = 1; seat <= seats; seat++)
      await send(w, code, seat, { t: 'line', line: solution });
  } else await playPexeso(w, code);
  expect(inner(w, code).state!.phase).toBe('ended');
}

/** The game was dealt from `settings`: Pexeso 2 x size cards of the set; Trail the level's board + limit. */
function expectDealtWith(s: RoomState & { game: PexesoGame | null }, settings: RoomSettings) {
  expect(s.settings).toEqual(settings);
  if ('size' in settings) {
    expect(s.game!.cards).toHaveLength(settings.size * 2);
    for (const p of s.game!.cards) expect(SET_PICTURES[settings.set]).toContain(p);
  } else {
    const size = settings.level <= 10 ? 4 : 6;
    expect(s.trail!.puzzle!.size).toBe(size);
    expect(s.trail!.limitMs).toBe(TRAIL_LIMIT_MS[settings.level]);
  }
}

describe('both games', () => {
  it('the table covers every game', () => {
    expect(TABLE.map((r) => r.game).sort()).toEqual(Object.keys(ROOM_SETTINGS).sort());
    for (const r of TABLE)
      for (const s of [r.start, r.change, r.change2]) expect(settingsValid(r.game, s)).toBe(true);
  });

  it('pexeso: 15/classic -> 30 cards of the classic set; 6 -> 12 cards (the probe flow)', async () => {
    const w = await load();
    const { code } = await room(w, TABLE[0], 2);
    await send(w, code, 1, { t: 'settings', settings: { size: 15, set: 'classic' } });
    await startGame(w, code);
    expect(inner(w, code).state!.game!.cards).toHaveLength(30);
    await playPexeso(w, code);
    await send(w, code, 1, { t: 'again' });
    await send(w, code, 2, { t: 'again' });
    expect(inner(w, code).state!.settings).toEqual({ size: 15, set: 'classic' });
    await send(w, code, 1, { t: 'settings', settings: { size: 6, set: 'classic' } });
    await startGame(w, code);
    expect(inner(w, code).state!.game!.cards).toHaveLength(12);
  });
});
