// SCRUM-437: protocol 5 pieces shared by the app and the rooms Worker (look query, start,
// cancelled, snapshot shape check). SCRUM-447: protocol 6 (game kind, trail race messages and
// snapshots). SCRUM-456: protocol 7 (settings in create, message, event, snapshot, lobby row).
import { describe, expect, it } from 'vitest';
import { PART_COUNTS } from '../../shared/bearLook';
import {
  CLOSE,
  connectQuery,
  encodeLook,
  parseClientMessage,
  parseConnectQuery,
  parseLook,
  parseServerMessage,
  ROOM_SEATS,
  ROOMS_PROTOCOL_VERSION,
  SEATS,
  TERMINAL_MESSAGES,
  TRAIL_COUNTDOWN_MS,
  TRAIL_LIMIT_MS,
  ROOM_GAMES,
  ROOM_SETTINGS,
  SNAPSHOT_KEYS,
  type ConnectParams,
  type RoomGame,
  type RoomSnapshot,
  type TrailSnapshot,
} from '../../shared/roomsProtocol';

const v = ROOMS_PROTOCOL_VERSION;
const TAB = 'abcdefghijklmnop';
const LOOK = { fur: 7, background: 0, head: 5, neck: 1, eyes: 3 };
const q = (s: string) => new URLSearchParams(s);

const snap = (over: Record<string, unknown> = {}): RoomSnapshot =>
  ({
    code: '0042',
    game: 'pexeso',
    settings: { size: 6, set: 'classic' },
    phase: 'playing',
    you: 2,
    seats: [
      { seat: 1, look: LOOK, presence: 'here', pairs: 1, ready: true, race: null },
      { seat: 2, look: null, presence: 'away', pairs: 0, ready: true, race: null },
      { seat: 4, look: null, presence: 'left', pairs: 2, ready: false, race: null },
    ],
    board: [],
    open: [],
    closing: false,
    turn: 1,
    result: null,
    ...over,
  }) as RoomSnapshot;

describe('protocol 5 basics', () => {
  it('version 7, 4 seats, cancelled close code and terminal message', () => {
    expect(v).toBe(7);
    expect(ROOM_SEATS).toBe(4);
    expect(SEATS).toEqual([1, 2, 3, 4]);
    expect(CLOSE.cancelled).toBe(4008);
    expect(new Set(Object.values(CLOSE)).size).toBe(Object.values(CLOSE).length);
    expect(TERMINAL_MESSAGES).toContain('cancelled');
  });

  it('start is a client message; nothing else new', () => {
    expect(parseClientMessage(JSON.stringify({ v, t: 'start' }))).toEqual({ v, t: 'start' });
    expect(parseClientMessage(JSON.stringify({ v: 4, t: 'start' }))).toBe('version');
    expect(parseClientMessage(JSON.stringify({ v: 5, t: 'start' }))).toBe('version');
    expect(parseClientMessage(JSON.stringify({ v, t: 'begin' }))).toBeNull();
  });
});

describe('look in the connect query', () => {
  it('encodes and parses fur.background.head.neck.eyes', () => {
    expect(encodeLook(LOOK)).toBe('7.0.5.1.3');
    expect(parseLook('7.0.5.1.3')).toEqual(LOOK);
    const max = {
      fur: PART_COUNTS.fur - 1,
      background: PART_COUNTS.background - 1,
      head: PART_COUNTS.head - 1,
      neck: PART_COUNTS.neck - 1,
      eyes: PART_COUNTS.eyes - 1,
    };
    expect(parseLook(encodeLook(max))).toEqual(max);
    expect(parseLook('0.0.0.0.0')).toEqual({ fur: 0, background: 0, head: 0, neck: 0, eyes: 0 });
  });

  it('anything else is bad: signs, leading zeros, out of range, wrong count, junk', () => {
    for (const bad of [
      '',
      '7.0.5.1',
      '7.0.5.1.3.0',
      '8.0.5.1.3', // fur out of range
      '7.8.5.1.3',
      '7.0.6.1.3',
      '7.0.5.6.3',
      '7.0.5.1.4',
      '-1.0.0.0.0',
      '+1.0.0.0.0',
      '01.0.0.0.0',
      '00.0.0.0.0',
      '1.0.0.0.0 ',
      ' 1.0.0.0.0',
      '1..0.0.0',
      '1.0.0.0.0.',
      '1,0,0,0,0',
      '1e0.0.0.0.0',
      '0x1.0.0.0.0',
      '1.5.0.0.0.0',
      '１.0.0.0.0',
      '99.0.0.0.0',
      '100.0.0.0.0',
    ])
      expect(parseLook(bad), bad).toBeNull();
  });

  it('parseConnectQuery: one valid look or none (guest = null); else bad', () => {
    const create = `v=${v}&op=create&tab=${TAB}&game=pexeso&size=6&set=classic&public=1`;
    const join = `v=${v}&op=join&tab=${TAB}&code=1234`;
    expect(parseConnectQuery(q(create))).toMatchObject({ op: 'create', look: null });
    expect(parseConnectQuery(q(`${create}&look=7.0.5.1.3`))).toEqual({
      op: 'create',
      game: 'pexeso',
      settings: { size: 6, set: 'classic' },
      public: true,
      tab: TAB,
      look: LOOK,
    });
    expect(parseConnectQuery(q(join))).toEqual({ op: 'join', code: '1234', tab: TAB, look: null });
    expect(parseConnectQuery(q(`${join}&from=list&look=7.0.5.1.3`))).toEqual({
      op: 'join',
      code: '1234',
      tab: TAB,
      listed: true,
      look: LOOK,
    });
    for (const bad of [
      '&look=',
      '&look=8.0.0.0.0',
      '&look=7.0.5.1.3&look=7.0.5.1.3',
      '&look=7.0.5.1',
      '&look=a.b.c.d.e',
      '&look=01.0.0.0.0',
      '&look=-0.0.0.0.0',
    ]) {
      expect(parseConnectQuery(q(create + bad)), bad).toBe('bad');
      expect(parseConnectQuery(q(join + bad)), bad).toBe('bad');
    }
  });

  it('connectQuery round-trips; a null or invalid look is not sent', () => {
    for (const look of [LOOK, null]) {
      const c = connectQuery({
        op: 'create',
        game: 'pexeso',
        settings: { size: 10, set: 'pokemon' },
        public: false,
        tab: TAB,
        look,
      });
      expect(parseConnectQuery(q(c))).toEqual({
        op: 'create',
        game: 'pexeso',
        settings: { size: 10, set: 'pokemon' },
        public: false,
        tab: TAB,
        look,
      });
      const j = connectQuery({ op: 'join', code: '0007', tab: TAB, look });
      expect(parseConnectQuery(q(j))).toEqual({ op: 'join', code: '0007', tab: TAB, look });
    }
    expect(connectQuery({ op: 'join', code: '0007', tab: TAB, look: { ...LOOK, head: 6 } })).toBe(
      `v=${v}&op=join&tab=${TAB}&code=0007`,
    );
  });

  it('rv-server #2: connectQuery with settings of another game (or junk) sends the game defaults, never undefined', () => {
    const mismatched = (game: RoomGame, settings: unknown) =>
      connectQuery({
        op: 'create',
        game,
        settings,
        public: false,
        tab: TAB,
        look: null,
      } as ConnectParams);
    expect(mismatched('pexeso' as RoomGame, { level: 10 })).toBe(
      `v=${v}&op=create&tab=${TAB}&game=pexeso&size=6&set=classic&public=0`,
    );
    expect(mismatched('trail', { size: 15, set: 'classic' })).toBe(
      `v=${v}&op=create&tab=${TAB}&game=trail&level=9&public=0`,
    );
    for (const junk of [{}, null, { size: 7, set: 'classic' }, { level: 13 }])
      for (const game of ROOM_GAMES) {
        const c = mismatched(game, junk);
        expect(c).not.toContain('undefined');
        expect(parseConnectQuery(q(c))).toMatchObject({
          game,
          settings: ROOM_SETTINGS[game].defaults,
        });
      }
  });
});

describe('parseServerMessage on pexeso snapshots', () => {
  const state = (s: unknown) => JSON.stringify({ v, t: 'state', s, now: 1 });

  it('accepts a pexeso snapshot as is', () => {
    const s = snap({
      result: {
        pairs: [
          { seat: 1, pairs: 2 },
          { seat: 4, pairs: 1 },
        ],
      },
    });
    expect(parseServerMessage(state(s))).toEqual({ v, t: 'state', s, now: 1 });
    expect(parseServerMessage(JSON.stringify({ v, t: 'cancelled' }))).toEqual({
      v,
      t: 'cancelled',
    });
  });

  it('drops wrong shapes (v4 tuples, bad seats, bad looks, you not seated)', () => {
    const base = snap();
    const junk: unknown[] = [
      { ...base, seats: undefined, scores: [0, 0], again: [false, false], friend: 'none' },
      { ...base, settings: { size: 6, set: 'Classic' } },
      { ...base, settings: { size: 8, set: 'classic' } },
      { ...base, settings: { size: 6 } },
      { ...base, settings: { size: 6, set: 'classic', level: 9 } },
      { ...base, settings: { level: 9 } },
      { ...base, settings: null },
      { ...base, settings: undefined, size: 6, set: 'classic' }, // a v6 shape
      { ...base, you: 5 },
      { ...base, turn: 0 },
      { ...base, phase: 'lobby' },
      { ...base, you: 3 }, // not in seats
      { ...base, seats: [...base.seats].reverse() },
      { ...base, seats: [base.seats[0], base.seats[0], base.seats[1]] },
      { ...base, seats: [{ ...base.seats[0], look: { ...LOOK, fur: 8 } }, base.seats[1]] },
      { ...base, seats: [{ ...base.seats[0], presence: 'gone' }, base.seats[1]] },
      { ...base, seats: [{ ...base.seats[0], pairs: -1 }, base.seats[1]] },
      { ...base, seats: [{ ...base.seats[0], ready: 1 }, base.seats[1]] },
      { ...base, seats: [{ ...base.seats[0], seat: 5 }, base.seats[1]] },
      { ...base, result: { winner: 1 } },
      { ...base, result: { pairs: [{ seat: 9, pairs: 1 }] } },
      { ...base, board: null },
      // protocol 6: game required, exact keys, race key on every seat (null in pexeso)
      { ...base, game: undefined },
      { ...base, game: 'trail' },
      { ...base, extra: 1 },
      { ...base, phase: 'countdown' },
      { ...base, seats: [{ ...base.seats[0], race: undefined }, base.seats[1]] },
      {
        ...base,
        seats: [{ ...base.seats[0], race: { state: 'solving', ms: null } }, base.seats[1]],
      },
      { ...base, seats: [{ ...base.seats[0], tab: 'abcdefghijkl' }, base.seats[1]] },
      null,
      [],
    ];
    for (const s of junk) expect(parseServerMessage(state(s)), JSON.stringify(s)).toBeNull();
    // another version is `version`
    expect(parseServerMessage(JSON.stringify({ v: 4, t: 'state', s: base, now: 1 }))).toBe(
      'version',
    );
  });
});

// ---------------------------------------------------------------- protocol 6 (SCRUM-447)

const PUZZLE = { size: 4, clues: [0, 5, 10, 15], walls: [[1, 2]] } as const;
const LINE = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12];
const tsnap = (over: Record<string, unknown> = {}): TrailSnapshot =>
  ({
    code: '0042',
    phase: 'playing',
    you: 2,
    seats: [
      {
        seat: 1,
        look: LOOK,
        presence: 'here',
        pairs: 0,
        ready: true,
        race: { state: 'finished', ms: 12345 },
      },
      {
        seat: 2,
        look: null,
        presence: 'away',
        pairs: 0,
        ready: true,
        race: { state: 'solving', ms: null },
      },
      {
        seat: 3,
        look: null,
        presence: 'left',
        pairs: 0,
        ready: false,
        race: { state: 'dnf', ms: null },
      },
    ],
    game: 'trail',
    settings: { level: 10 },
    goAt: 1_700_000_000_000,
    limitMs: TRAIL_LIMIT_MS[10],
    puzzle: PUZZLE,
    mine: null,
    result: null,
    ...over,
  }) as unknown as TrailSnapshot;

describe('protocol 6 constants', () => {
  it('games, countdown, one time-limit table per level', () => {
    expect(ROOM_GAMES).toEqual(['pexeso', 'trail']);
    expect(TRAIL_COUNTDOWN_MS).toBe(3000);
    expect(TRAIL_LIMIT_MS).toEqual({ 9: 180_000, 10: 180_000, 11: 360_000, 12: 360_000 });
    expect(SNAPSHOT_KEYS.trail).not.toContain('solution');
  });
});

describe('protocol 6 connect query', () => {
  const base = `v=${v}&op=create&tab=${TAB}&public=0`;

  it('trail create: exactly one game=trail and one level 9..12', () => {
    for (const level of [9, 10, 11, 12] as const) {
      const p = parseConnectQuery(q(`${base}&game=trail&level=${level}`));
      expect(p).toEqual({
        op: 'create',
        game: 'trail',
        settings: { level },
        public: false,
        tab: TAB,
        look: null,
      });
      const c = connectQuery({
        op: 'create',
        game: 'trail',
        settings: { level },
        public: true,
        tab: TAB,
        look: LOOK,
      });
      expect(c).toBe(
        `v=${v}&op=create&tab=${TAB}&game=trail&level=${level}&public=1&look=7.0.5.1.3`,
      );
      expect(parseConnectQuery(q(c))).toEqual({
        op: 'create',
        game: 'trail',
        settings: { level },
        public: true,
        tab: TAB,
        look: LOOK,
      });
    }
  });

  it('pexeso create says game=pexeso', () => {
    const c = connectQuery({
      op: 'create',
      game: 'pexeso',
      settings: { size: 6, set: 'classic' },
      public: false,
      tab: TAB,
      look: null,
    });
    expect(c).toBe(`v=${v}&op=create&tab=${TAB}&game=pexeso&size=6&set=classic&public=0`);
  });

  it('anything else is bad', () => {
    for (const bad of [
      '&size=6&set=classic', // no game (a v5-shaped create)
      '&game=pexeso&game=pexeso&size=6&set=classic',
      '&game=Pexeso&size=6&set=classic',
      '&game=chess&size=6&set=classic',
      '&game=&size=6&set=classic',
      '&game=pexeso&size=6&set=classic&level=9',
      '&game=pexeso&size=6&size=6&set=classic',
      '&game=pexeso&size=06&set=classic',
      '&game=trail',
      '&game=trail&level=',
      '&game=trail&level=8',
      '&game=trail&level=13',
      '&game=trail&level=09',
      '&game=trail&level=+9',
      '&game=trail&level=9.0',
      '&game=trail&level=1e1',
      '&game=trail&level=%209',
      '&game=trail&level=9&level=9',
      '&game=trail&level=9&size=6',
      '&game=trail&level=9&set=classic',
      '&game=trail&game=pexeso&level=9',
    ])
      expect(parseConnectQuery(q(base + bad)), bad).toBe('bad');
    // public is still required exactly once
    expect(parseConnectQuery(q(`v=${v}&op=create&tab=${TAB}&game=trail&level=9`))).toBe('bad');
    // a v5 client is another version
    expect(parseConnectQuery(q(`v=5&op=create&tab=${TAB}&size=6&set=classic&public=0`))).toBe(
      'version',
    );
  });
});

describe('protocol 6 client messages', () => {
  const parse = (m: unknown) => parseClientMessage(JSON.stringify(m));

  it('protocol 7: level is gone; settings = exactly {v,t,settings}, a plain object of 1..4 string/number values', () => {
    expect(parse({ v, t: 'level', level: 9 })).toBeNull();
    for (const settings of [
      { level: 12 },
      { size: 15, set: 'classic' },
      // shape only: the ROOM checks values/keys against its own game
      { level: 13 },
      { size: 6, set: 'classic', level: 9 },
      { a: 1, b: 2, c: 'x', d: 4 },
    ])
      expect(parse({ v, t: 'settings', settings })).toEqual({ v, t: 'settings', settings });
    for (const bad of [
      {},
      { a: 1, b: 2, c: 3, d: 4, e: 5 },
      { level: null },
      { level: true },
      { level: [9] },
      { level: { n: 9 } },
      [9],
      null,
      9,
      'level',
      undefined,
    ])
      expect(parse({ v, t: 'settings', settings: bad }), JSON.stringify(bad)).toBeNull();
    expect(parse({ v, t: 'settings', settings: { level: 9 }, x: 1 })).toBeNull();
    expect(parse({ v, t: 'settings', settings: { level: 9 }, level: 9 })).toBeNull();
    expect(parse({ v: 6, t: 'settings', settings: { level: 9 } })).toBe('version');
    expect(parse({ v: 6, t: 'level', level: 9 })).toBe('version');
    // a __proto__ key stays a plain own key (no prototype change)
    const proto = parseClientMessage(`{"v":${v},"t":"settings","settings":{"__proto__":{"x":1}}}`);
    expect(proto).toBeNull();
    const p2 = parseClientMessage(`{"v":${v},"t":"settings","settings":{"__proto__":9}}`);
    expect(p2 && p2 !== 'version' && p2.t === 'settings' && Object.keys(p2.settings)).toEqual([
      '__proto__',
    ]);
    expect(Object.getPrototypeOf((p2 as { settings: object }).settings)).toBe(Object.prototype);
    // over the raw cap = junk
    expect(
      parseClientMessage(`{"v":${v},"t":"settings","settings":{"level":9${' '.repeat(200)}}}`),
    ).toBeNull();
  });

  it('line: exactly {v,t,line}, 1..36 distinct integers 0..35; the longest fits the cap', () => {
    const full = Array.from({ length: 36 }, (_, i) => 35 - i);
    expect(parse({ v, t: 'line', line: full })).toEqual({ v, t: 'line', line: full });
    expect(JSON.stringify({ v, t: 'line', line: full }).length).toBeLessThanOrEqual(200);
    expect(parse({ v, t: 'line', line: [0] })).toEqual({ v, t: 'line', line: [0] });
    expect(parse({ v, t: 'line', line: LINE })).toEqual({ v, t: 'line', line: LINE });
    for (const bad of [
      [],
      [0, 0],
      [0, 36],
      [-1],
      [1.5],
      ['1'],
      [null],
      Array.from({ length: 37 }, (_, i) => i % 36),
      'x',
      null,
      { 0: 1 },
    ])
      expect(parse({ v, t: 'line', line: bad }), JSON.stringify(bad)).toBeNull();
    expect(parse({ v, t: 'line', line: [0], extra: true })).toBeNull();
    // over the raw cap (spaces) = junk
    expect(parseClientMessage(`{"v":${v},"t":"line","line":[${' '.repeat(200)}0]}`)).toBeNull();
  });
});

describe('parseServerMessage on trail snapshots', () => {
  const state = (s: unknown, ev?: unknown) =>
    JSON.stringify({ v, t: 'state', s, ...(ev ? { ev } : {}), now: 1 });

  it('accepts every phase as is', () => {
    const ok: TrailSnapshot[] = [
      tsnap({
        phase: 'waiting',
        goAt: null,
        puzzle: null,
        seats: [{ seat: 2, look: null, presence: 'here', pairs: 0, ready: true, race: null }],
      }),
      tsnap({
        phase: 'countdown',
        puzzle: null,
        seats: [{ seat: 2, look: null, presence: 'here', pairs: 0, ready: true, race: null }],
      }),
      tsnap(),
      tsnap({ mine: LINE }),
      tsnap({
        phase: 'ended',
        result: {
          times: [
            { seat: 1, state: 'finished', ms: 12345 },
            { seat: 2, state: 'dnf', ms: null },
            { seat: 3, state: 'left', ms: null },
          ],
        },
      }),
      tsnap({ phase: 'closed' }),
    ];
    for (const s of ok) {
      expect(parseServerMessage(state(s)), s.phase).toEqual({ v, t: 'state', s, now: 1 });
    }
    const sev = { k: 'settings', settings: { level: 11 } };
    expect(
      parseServerMessage(
        state(
          tsnap({
            phase: 'waiting',
            goAt: null,
            puzzle: null,
            seats: [{ seat: 2, look: null, presence: 'here', pairs: 0, ready: true, race: null }],
            settings: { level: 11 },
          }),
          sev,
        ),
      ),
    ).toMatchObject({ ev: sev });
    const ev = { k: 'finished', seat: 1, ms: 12345 };
    expect(parseServerMessage(state(tsnap(), ev))).toEqual({
      v,
      t: 'state',
      s: tsnap(),
      ev,
      now: 1,
    });
  });

  it('drops a solution anywhere, extra keys and wrong shapes', () => {
    const base = tsnap() as unknown as Record<string, unknown>;
    const seats = base.seats as Record<string, unknown>[];
    const junk: unknown[] = [
      { ...base, solution: LINE },
      { ...base, puzzle: { ...PUZZLE, solution: LINE } },
      { ...base, puzzle: { ...PUZZLE, level: 10 } },
      { ...base, lines: { 1: LINE } },
      { ...base, size: 4 },
      { ...base, level: 10 }, // a v6 key next to settings
      { ...base, settings: undefined, level: 10 }, // a v6 shape
      { ...base, settings: { level: 13 } },
      { ...base, settings: { level: '10' } },
      { ...base, settings: { level: 10, size: 6 } },
      { ...base, settings: { size: 6, set: 'classic' } },
      { ...base, settings: {} },
      { ...base, goAt: -1 },
      { ...base, goAt: '1' },
      { ...base, limitMs: 0 },
      { ...base, puzzle: { ...PUZZLE, size: 5 } },
      { ...base, puzzle: { ...PUZZLE, clues: [0, 16] } },
      { ...base, puzzle: { ...PUZZLE, clues: [0, 0] } },
      { ...base, puzzle: { ...PUZZLE, walls: [[1]] } },
      { ...base, puzzle: { ...PUZZLE, walls: [[1, 99]] } },
      { ...base, mine: LINE.slice(1) }, // not a full line
      { ...base, mine: LINE, puzzle: null },
      { ...base, mine: [...LINE.slice(1), 16] },
      { ...base, result: { times: [{ seat: 1, state: 'finished', ms: null }] } },
      { ...base, result: { times: [{ seat: 1, state: 'dnf', ms: 5 }] } },
      { ...base, result: { times: [{ seat: 1, state: 'won', ms: 5 }] } },
      { ...base, result: { times: [{ seat: 1, state: 'left', ms: null, line: LINE }] } },
      { ...base, result: { pairs: [] } },
      { ...base, seats: [{ ...seats[0], race: { state: 'finished', ms: null } }, seats[1]] },
      { ...base, seats: [{ ...seats[0], race: { state: 'solving', ms: 3 } }, seats[1]] },
      {
        ...base,
        seats: [{ ...seats[0], race: { state: 'finished', ms: 3, line: LINE } }, seats[1]],
      },
      { ...base, seats: [{ ...seats[0], race: { state: 'racing', ms: null } }, seats[1]] },
      { ...base, seats: [{ ...seats[0], line: LINE }, seats[1]] },
      { ...base, board: [] },
      { ...base, game: 'pexeso' },
    ];
    for (const s of junk) expect(parseServerMessage(state(s)), JSON.stringify(s)).toBeNull();
  });
});
