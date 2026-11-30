// SCRUM-368: wrong-join rate limit (AC9), origin allowlist, codes and the versioned protocol.
import { describe, expect, it } from 'vitest';
import {
  connectQuery,
  parseClientMessage,
  parseConnectQuery,
  parseServerMessage,
  ROOM_CODE_RE,
  ROOMS_PROTOCOL_VERSION,
  WRONG_JOINS_PER_MINUTE,
} from '../shared/roomsProtocol';
import { originAllowed, randomCode, WrongJoinLimiter } from './guard';

const TAB = 'abcdefghijkl1234';
const q = (s: string) => new URLSearchParams(s);

describe('wrong-join rate limit (AC9)', () => {
  it('refuses a client after 20 wrong codes within a minute, then lets it in again', () => {
    const l = new WrongJoinLimiter(WRONG_JOINS_PER_MINUTE);
    const t0 = 1_000_000;
    for (let k = 0; k < 20; k++) {
      expect(l.blocked('client-a', t0 + k)).toBe(false);
      l.wrong('client-a', t0 + k);
    }
    expect(l.blocked('client-a', t0 + 30)).toBe(true); // the 21st attempt is refused
    expect(l.blocked('client-b', t0 + 30)).toBe(false); // other clients are not affected
    expect(l.blocked('client-a', t0 + 59_999)).toBe(true);
    expect(l.blocked('client-a', t0 + 60_000)).toBe(false); // the first wrong code left the window
  });

  it('counts per client and keeps only the last minute in memory', () => {
    const l = new WrongJoinLimiter(20, 60_000, 3);
    l.wrong('a', 0);
    l.wrong('b', 0);
    l.wrong('c', 0);
    expect(l.size).toBe(3);
    l.wrong('d', 60_000); // full -> prune drops a, b, c
    expect(l.size).toBe(1);
    l.prune(120_000);
    expect(l.size).toBe(0);
  });

  it('allows 20 wrong codes (limit is "more than 20")', () => {
    expect(WRONG_JOINS_PER_MINUTE).toBe(20);
  });
});

describe('origin allowlist', () => {
  it('live accepts only the live app', () => {
    expect(originAllowed('https://bearmatics.pro22.workers.dev', 'live')).toBe(true);
    for (const o of [
      'https://feat-x-bearmatics.pro22.workers.dev',
      'http://localhost:5173',
      'http://bearmatics.pro22.workers.dev',
      'https://evil.example',
      null,
      '',
    ])
      expect(originAllowed(o, 'live')).toBe(false);
  });

  it('preview accepts branch previews and localhost', () => {
    for (const o of [
      'https://feat-scrum-368-pexeso-2p-bearmatics.pro22.workers.dev',
      'https://abc123-bearmatics.pro22.workers.dev',
      'http://localhost:4173',
      'http://127.0.0.1:8790',
      'http://localhost',
    ])
      expect(originAllowed(o, 'preview')).toBe(true);
    for (const o of [
      'https://bearmatics.pro22.workers.dev.evil.example',
      'https://x-bearmatics.pro22.workers.dev:8443',
      'https://evil.example/-bearmatics.pro22.workers.dev',
      'http://feat-bearmatics.pro22.workers.dev',
      'http://localhost.evil.example',
      'https://localhost:5173',
      null,
    ])
      expect(originAllowed(o, 'preview')).toBe(false);
  });
});

describe('codes', () => {
  it('accepts exactly 4 digits', () => {
    for (const c of ['0000', '1234', '9999']) expect(ROOM_CODE_RE.test(c)).toBe(true);
    for (const c of ['123', '12345', 'abcd', '12a4', ' 1234', '1234\n', '١٢٣٤', ''])
      expect(ROOM_CODE_RE.test(c)).toBe(false);
  });

  it('random codes cover 0000-9999', () => {
    expect(randomCode(() => 0)).toBe('0000');
    expect(randomCode(() => 0.0042)).toBe('0042');
    expect(randomCode(() => 0.99999999)).toBe('9999');
    expect(randomCode(() => 1)).toBe('9999');
  });
});

describe('connect query (checked before any room is touched)', () => {
  it('round-trips create and join', () => {
    expect(parseConnectQuery(q(connectQuery({ op: 'create', size: 10, tab: TAB })))).toEqual({
      op: 'create',
      size: 10,
      tab: TAB,
    });
    expect(parseConnectQuery(q(connectQuery({ op: 'join', code: '0007', tab: TAB })))).toEqual({
      op: 'join',
      code: '0007',
      tab: TAB,
    });
  });

  it('refuses another protocol version and malformed requests', () => {
    expect(parseConnectQuery(q(`v=999&op=join&code=1234&tab=${TAB}`))).toBe('version');
    expect(parseConnectQuery(q(`op=join&code=1234&tab=${TAB}`))).toBe('version');
    const v = ROOMS_PROTOCOL_VERSION;
    for (const bad of [
      `v=${v}&op=join&code=123&tab=${TAB}`,
      `v=${v}&op=join&code=12345&tab=${TAB}`,
      `v=${v}&op=join&code=1234&tab=short`,
      `v=${v}&op=join&code=1234&tab=UPPERCASEUPPERCASE`,
      `v=${v}&op=create&size=8&tab=${TAB}`,
      `v=${v}&op=create&size=06&tab=${TAB}`,
      `v=${v}&op=delete&code=1234&tab=${TAB}`,
    ])
      expect(parseConnectQuery(q(bad))).toBe('bad');
  });
});

describe('messages carry the protocol version', () => {
  const v = ROOMS_PROTOCOL_VERSION;
  it('parses client messages and flags other versions', () => {
    expect(parseClientMessage(JSON.stringify({ v, t: 'flip', i: 3 }))).toEqual({
      v,
      t: 'flip',
      i: 3,
    });
    expect(parseClientMessage(JSON.stringify({ v, t: 'again' }))).toEqual({ v, t: 'again' });
    expect(parseClientMessage(JSON.stringify({ v, t: 'leave' }))).toEqual({ v, t: 'leave' });
    expect(parseClientMessage(JSON.stringify({ v, t: 'ping', c: 5 }))).toEqual({
      v,
      t: 'ping',
      c: 5,
    });
    expect(parseClientMessage(JSON.stringify({ v: v + 1, t: 'flip', i: 3 }))).toBe('version');
    expect(parseClientMessage(JSON.stringify({ t: 'flip', i: 3 }))).toBe('version');
    for (const junk of [
      'hb',
      '{',
      'null',
      '[]',
      JSON.stringify({ v, t: 'flip', i: '3' }),
      JSON.stringify({ v, t: 'x' }),
      'x'.repeat(500),
    ])
      expect(parseClientMessage(junk)).toBeNull();
    expect(parseClientMessage(new ArrayBuffer(4))).toBeNull();
  });

  it('client side: a server of another version is a version mismatch', () => {
    expect(parseServerMessage(JSON.stringify({ v, t: 'full' }))).toEqual({ v, t: 'full' });
    expect(parseServerMessage(JSON.stringify({ v: v + 1, t: 'state' }))).toBe('version');
    expect(parseServerMessage(JSON.stringify({ v: 999, t: 'version' }))).toBe('version');
    expect(parseServerMessage('hb-ok')).toBeNull();
  });
});
