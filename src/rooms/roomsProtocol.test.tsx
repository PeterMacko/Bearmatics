// SCRUM-437: protocol 5 pieces shared by the app and the rooms Worker (look query, start,
// cancelled, v5 snapshot shape check).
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
  type RoomSnapshot,
} from '../../shared/roomsProtocol';

const v = ROOMS_PROTOCOL_VERSION;
const TAB = 'abcdefghijklmnop';
const LOOK = { fur: 7, background: 0, head: 5, neck: 1, eyes: 3 };
const q = (s: string) => new URLSearchParams(s);

const snap = (over: Record<string, unknown> = {}): RoomSnapshot =>
  ({
    code: '0042',
    size: 6,
    set: 'classic',
    phase: 'playing',
    you: 2,
    seats: [
      { seat: 1, look: LOOK, presence: 'here', pairs: 1, ready: true },
      { seat: 2, look: null, presence: 'away', pairs: 0, ready: true },
      { seat: 4, look: null, presence: 'left', pairs: 2, ready: false },
    ],
    board: [],
    open: [],
    closing: false,
    turn: 1,
    result: null,
    ...over,
  }) as RoomSnapshot;

describe('protocol 5 basics', () => {
  it('version 5, 4 seats, cancelled close code and terminal message', () => {
    expect(v).toBe(5);
    expect(ROOM_SEATS).toBe(4);
    expect(SEATS).toEqual([1, 2, 3, 4]);
    expect(CLOSE.cancelled).toBe(4008);
    expect(new Set(Object.values(CLOSE)).size).toBe(Object.values(CLOSE).length);
    expect(TERMINAL_MESSAGES).toContain('cancelled');
  });

  it('start is a client message; nothing else new', () => {
    expect(parseClientMessage(JSON.stringify({ v, t: 'start' }))).toEqual({ v, t: 'start' });
    expect(parseClientMessage(JSON.stringify({ v: 4, t: 'start' }))).toBe('version');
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
    const create = `v=${v}&op=create&tab=${TAB}&size=6&set=classic&public=1`;
    const join = `v=${v}&op=join&tab=${TAB}&code=1234`;
    expect(parseConnectQuery(q(create))).toMatchObject({ op: 'create', look: null });
    expect(parseConnectQuery(q(`${create}&look=7.0.5.1.3`))).toEqual({
      op: 'create',
      size: 6,
      set: 'classic',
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
        size: 10,
        set: 'pokemon',
        public: false,
        tab: TAB,
        look,
      });
      expect(parseConnectQuery(q(c))).toEqual({
        op: 'create',
        size: 10,
        set: 'pokemon',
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
});

describe('parseServerMessage on v5 snapshots', () => {
  const state = (s: unknown) => JSON.stringify({ v, t: 'state', s, now: 1 });

  it('accepts a v5 snapshot as is', () => {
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
      { ...base, set: 'Classic' },
      { ...base, size: 8 },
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
