// SCRUM-368: wrong-join rate limit (AC9), origin allowlist, codes and the versioned protocol.
import { describe, expect, it, vi } from 'vitest';
import {
  connectQuery,
  CREATES_PER_MINUTE,
  parseClientMessage,
  parseConnectQuery,
  parseServerMessage,
  ROOM_CODE_RE,
  ROOM_WAIT_MS,
  ROOMS_PROTOCOL_VERSION,
  WAITING_ROOMS_PER_CLIENT,
  WRONG_JOINS_PER_MINUTE,
} from '../shared/roomsProtocol';
import { PEXESO_SETS } from '../src/logic/pexeso';
import {
  cryptoRandom,
  limiterAddress,
  MessageRate,
  originAllowed,
  randomCode,
  SlidingLimiter,
  limitsOff,
  WaitingRooms,
  WrongJoinLimiter,
} from './guard';

const TAB = 'abcdefghijkl1234';
const q = (s: string) => new URLSearchParams(s);

describe('wrong-join rate limit (AC9)', () => {
  it('refuses a client after 20 wrong codes within a minute, then lets it in again', () => {
    const l = new WrongJoinLimiter(WRONG_JOINS_PER_MINUTE);
    const t0 = 1_000_000;
    for (let k = 0; k < 20; k++) expect(l.attempt('client-a', t0 + k)).toBe(true);
    expect(l.attempt('client-a', t0 + 30)).toBe(false); // the 21st attempt is refused
    expect(l.attempt('client-b', t0 + 30)).toBe(true); // other clients are not affected
    expect(l.blocked('client-a', t0 + 59_999)).toBe(true);
    expect(l.attempt('client-a', t0 + 60_000)).toBe(true); // the first one left the window
  });

  it('SCRUM-371: check and count are one step (attempts in flight count), right codes are refunded', () => {
    const l = new SlidingLimiter(20);
    // 50 at the same moment, none settled yet: only 20 pass
    const passed = Array.from({ length: 50 }, () => l.attempt('k', 5)).filter(Boolean);
    expect(passed).toHaveLength(20);
    // refunds (right codes) give the budget back
    for (let k = 0; k < 5; k++) l.refund('k');
    expect(Array.from({ length: 10 }, () => l.attempt('k', 6)).filter(Boolean)).toHaveLength(5);
    l.refund('nobody'); // harmless
  });

  it('counts per client and keeps only the last minute in memory', () => {
    const l = new WrongJoinLimiter(20, 60_000, 3);
    l.attempt('a', 0);
    l.attempt('b', 0);
    l.attempt('c', 0);
    expect(l.size).toBe(3);
    l.attempt('d', 60_000); // over the cap -> prune drops a, b, c
    expect(l.size).toBe(1);
    l.prune(120_000);
    expect(l.size).toBe(0);
  });

  it('SCRUM-371: hard size cap, least recently used clients go first; prune at most once a second', () => {
    const l = new SlidingLimiter(2, 60_000, 100);
    for (let k = 0; k < 100; k++) l.attempt(`k${k}`, 0);
    l.attempt('k0', 1); // k0 used again: now the most recent (and at its limit)
    for (let k = 100; k < 199; k++) {
      l.attempt(`k${k}`, 2);
      expect(l.size).toBeLessThanOrEqual(100);
    }
    expect(l.blocked('k0', 3)).toBe(true); // kept: recently used
    expect(l.blocked('k198', 3)).toBe(false); // newest, 1 attempt
    l.attempt('k1', 3); // k1 was forgotten: starts again from 1
    expect(l.blocked('k1', 3)).toBe(false);
    for (let k = 199; k < 1000; k++) l.attempt(`k${k}`, 4);
    expect(l.size).toBe(100);
    const prune = vi.spyOn(l, 'prune');
    for (let k = 1000; k < 3000; k++) l.attempt(`k${k}`, 10 + Math.floor(k / 1000));
    expect(prune.mock.calls.length).toBeLessThanOrEqual(3); // not on every call
  });

  it('SCRUM-371 re-review #3: create limit is 30 a minute (a class starting games together)', () => {
    expect(CREATES_PER_MINUTE).toBe(30);
  });

  it('allows 20 wrong codes (limit is "more than 20")', () => {
    expect(WRONG_JOINS_PER_MINUTE).toBe(20);
  });
});

describe('SCRUM-371: limiter key and message limit', () => {
  it('IPv4 counts in full, IPv6 by its /64 prefix', () => {
    expect(limiterAddress('203.0.113.7')).toBe('203.0.113.7');
    expect(limiterAddress('203.0.113.8')).not.toBe(limiterAddress('203.0.113.7'));
    const a = limiterAddress('2001:db8:85a3:1234:aaaa:bbbb:cccc:dddd');
    expect(a).toBe('2001:db8:85a3:1234::/64');
    expect(limiterAddress('2001:0db8:85a3:1234:1::2')).toBe(a);
    expect(limiterAddress('2001:DB8:85A3:1234::1')).toBe(a);
    expect(limiterAddress('2001:db8:85a3:1235::1')).not.toBe(a);
    expect(limiterAddress('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(limiterAddress('::1')).toBe('0:0:0:0::/64');
    expect(limiterAddress('::ffff:198.51.100.4')).toBe('198.51.100.4');
    expect(limiterAddress('unknown')).toBe('unknown');
  });

  it('a socket gets 20 messages a second; 3 flooded seconds in a row close it', () => {
    const r = new MessageRate();
    const t = 1_000_000;
    for (let k = 0; k < 20; k++) expect(r.take(t)).toBe('ok');
    expect(r.take(t + 10)).toBe('drop');
    for (let k = 0; k < 20; k++) expect(r.take(t + 1000)).toBe('ok');
    expect(r.take(t + 1000)).toBe('drop');
    for (let k = 0; k < 20; k++) r.take(t + 2000);
    expect(r.take(t + 2000)).toBe('close');
  });

  it('a quiet second resets the strikes', () => {
    const r = new MessageRate();
    for (const sec of [0, 1, 3, 4]) {
      for (let k = 0; k < 20; k++) r.take(sec * 1000);
      expect(r.take(sec * 1000)).toBe('drop');
    }
  });

  it('codes and boards use the crypto random source', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    for (let k = 0; k < 100; k++) {
      const x = cryptoRandom();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    expect(spy).toHaveBeenCalled();
    expect(randomCode(cryptoRandom)).toMatch(ROOM_CODE_RE);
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
  it('round-trips create (with every card set) and join', () => {
    for (const set of PEXESO_SETS) {
      for (const pub of [false, true]) {
        const query = connectQuery({
          op: 'create',
          game: 'pexeso',
          settings: { size: 10, set },
          public: pub,
          tab: TAB,
          look: null,
        });
        expect(q(query).get('set')).toBe(set);
        expect(q(query).get('public')).toBe(pub ? '1' : '0');
        expect(parseConnectQuery(q(query))).toEqual({
          op: 'create',
          game: 'pexeso',
          settings: { size: 10, set },
          public: pub,
          tab: TAB,
          look: null,
        });
      }
    }
    expect(
      parseConnectQuery(q(connectQuery({ op: 'join', code: '0007', tab: TAB, look: null }))),
    ).toEqual({
      op: 'join',
      code: '0007',
      tab: TAB,
      look: null,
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
      `v=${v}&op=create&game=pexeso&size=8&set=classic&public=0&tab=${TAB}`,
      `v=${v}&op=create&game=pexeso&size=06&set=classic&public=0&tab=${TAB}`,
      `v=${v}&op=delete&code=1234&tab=${TAB}`,
    ])
      expect(parseConnectQuery(q(bad))).toBe('bad');
  });

  it('SCRUM-391 (protocol 3): create needs exactly one known card set (missing, unknown, case variant = bad)', () => {
    const v = ROOMS_PROTOCOL_VERSION;
    const create = (rest: string) =>
      q(`v=${v}&op=create&game=pexeso&size=6&public=0&tab=${TAB}${rest}`);
    for (const set of PEXESO_SETS)
      expect(parseConnectQuery(create(`&set=${set}`))).toEqual({
        op: 'create',
        game: 'pexeso',
        settings: { size: 6, set },
        public: false,
        tab: TAB,
        look: null,
      });
    for (const bad of [
      '',
      '&set=',
      '&set=Classic',
      '&set=CLASSIC',
      `&set=${PEXESO_SETS[1].toUpperCase()}`,
      `&set=${PEXESO_SETS[1][0].toUpperCase()}${PEXESO_SETS[1].slice(1)}`,
      '&set=%20classic',
      '&set=classic%20',
      '&set=animals',
      '&set=0',
      '&set=classic&set=classic',
      `&set=classic&set=${PEXESO_SETS[1]}`,
    ])
      expect(parseConnectQuery(create(bad)), bad).toBe('bad');
    // Joining needs no set (the room has the creator's); one sent along changes nothing.
    expect(parseConnectQuery(q(`v=${v}&op=join&code=1234&tab=${TAB}`))).toEqual({
      op: 'join',
      code: '1234',
      tab: TAB,
      look: null,
    });
    expect(parseConnectQuery(q(`v=${v}&op=join&code=1234&set=x&tab=${TAB}`))).toEqual({
      op: 'join',
      code: '1234',
      tab: TAB,
      look: null,
    });
  });

  it('SCRUM-429 (protocol 4): create needs exactly one public=0|1; join takes only from=list', () => {
    expect(ROOMS_PROTOCOL_VERSION).toBeGreaterThanOrEqual(4);
    const v = ROOMS_PROTOCOL_VERSION;
    const create = (rest: string) =>
      q(`v=${v}&op=create&game=pexeso&size=6&set=classic&tab=${TAB}${rest}`);
    expect(parseConnectQuery(create('&public=1'))).toEqual({
      op: 'create',
      game: 'pexeso',
      settings: { size: 6, set: 'classic' },
      public: true,
      tab: TAB,
      look: null,
    });
    for (const bad of [
      '',
      '&public=',
      '&public=true',
      '&public=2',
      '&public=0&public=0',
      '&public=1&public=0',
      '&public=%201',
    ])
      expect(parseConnectQuery(create(bad)), bad).toBe('bad');
    const join = (rest: string) => q(`v=${v}&op=join&code=1234&tab=${TAB}${rest}`);
    expect(parseConnectQuery(join('&from=list'))).toEqual({
      op: 'join',
      code: '1234',
      tab: TAB,
      listed: true,
      look: null,
    });
    expect(parseConnectQuery(join(''))).toEqual({
      op: 'join',
      code: '1234',
      tab: TAB,
      look: null,
    });
    for (const bad of ['&from=', '&from=List', '&from=keypad', '&from=list&from=list'])
      expect(parseConnectQuery(join(bad)), bad).toBe('bad');
    expect(connectQuery({ op: 'join', code: '0042', tab: TAB, listed: true, look: null })).toBe(
      `v=${v}&op=join&tab=${TAB}&code=0042&from=list`,
    );
    expect(connectQuery({ op: 'join', code: '0042', tab: TAB, listed: false, look: null })).toBe(
      `v=${v}&op=join&tab=${TAB}&code=0042`,
    );
  });

  it('SCRUM-429: a protocol 3 app (create without public) gets the version answer, not bad', () => {
    expect(parseConnectQuery(q(`v=3&op=create&size=6&set=classic&tab=${TAB}`))).toBe('version');
    expect(parseConnectQuery(q(`v=3&op=join&code=1234&tab=${TAB}`))).toBe('version');
    expect(parseClientMessage(JSON.stringify({ v: 3, t: 'flip', i: 0 }))).toBe('version');
  });

  it('SCRUM-437: a protocol 4 app gets the version answer on /ws (create, join) and for messages', () => {
    expect(parseConnectQuery(q(`v=4&op=create&size=6&set=classic&public=1&tab=${TAB}`))).toBe(
      'version',
    );
    expect(parseConnectQuery(q(`v=4&op=join&code=1234&tab=${TAB}`))).toBe('version');
    expect(parseClientMessage(JSON.stringify({ v: 4, t: 'flip', i: 0 }))).toBe('version');
  });

  it('SCRUM-391: an app of protocol 2 (create without a set) gets the version answer, not bad', () => {
    expect(parseConnectQuery(q(`v=2&op=create&size=6&tab=${TAB}`))).toBe('version');
    expect(parseConnectQuery(q(`v=2&op=join&code=1234&tab=${TAB}`))).toBe('version');
    expect(parseClientMessage(JSON.stringify({ v: 2, t: 'flip', i: 0 }))).toBe('version');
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
    expect(parseServerMessage(JSON.stringify({ v: 2, t: 'state', s: { code: '1234' } }))).toBe(
      'version',
    );
    expect(parseServerMessage(JSON.stringify({ v: 999, t: 'version' }))).toBe('version');
    expect(parseServerMessage('hb-ok')).toBeNull();
  });

  it('SCRUM-391: a state message carries the room card set; the client takes only a known one', () => {
    const state = (s: unknown) => JSON.stringify({ v, t: 'state', s, now: 1 });
    const snap = {
      code: '1234',
      game: 'pexeso',
      phase: 'waiting',
      you: 1,
      seats: [{ seat: 1, look: null, presence: 'here', pairs: 0, ready: true, race: null }],
      board: [],
      open: [],
      closing: false,
      turn: 1,
      result: null,
    };
    for (const set of PEXESO_SETS) {
      const m = parseServerMessage(state({ ...snap, settings: { size: 6, set } }));
      expect(m).toMatchObject({ t: 'state', s: { settings: { size: 6, set } } });
    }
    for (const s of [
      snap,
      { ...snap, settings: { size: 6, set: null } },
      { ...snap, settings: { size: 6, set: 'Classic' } },
      { ...snap, settings: { size: 6, set: 'animals' } },
      { ...snap, settings: { size: 6, set: 1 } },
      { ...snap, settings: { size: 6 } },
      { ...snap, size: 6, set: 'classic' }, // protocol 6 shape
      null,
      'classic',
    ])
      expect(parseServerMessage(state(s)), JSON.stringify(s)).toBeNull();
    expect(parseServerMessage(JSON.stringify({ v, t: 'state' }))).toBeNull();
  });
});

describe('SCRUM-371 re-review #1: waiting rooms per client', () => {
  it('SCRUM-368 crfix3: the cap is 10 (a class behind one IPv4; 10,000 codes / 10 = 1,000 addresses to fill them)', () => {
    expect(WAITING_ROOMS_PER_CLIENT).toBe(10);
    const w = new WaitingRooms(WAITING_ROOMS_PER_CLIENT);
    for (let k = 0; k < 10; k++) expect(w.reserve('a', 0)).toBe(true);
    expect(w.reserve('a', 0)).toBe(false);
  });

  it('at most 3 at a time (a WaitingRooms of 3); a joined, left or failed one frees its place', () => {
    const w = new WaitingRooms(3);
    const t = 1_000_000;
    for (const code of ['0001', '0002', '0003']) {
      expect(w.reserve('a', t)).toBe(true);
      w.bind('a', code, t);
    }
    expect(w.reserve('a', t)).toBe(false); // the 4th
    expect(w.reserve('b', t)).toBe(true); // other clients are not affected
    w.cancel('b');
    w.release('0002'); // joined or deleted
    expect(w.reserve('a', t)).toBe(true);
    expect(w.reserve('a', t)).toBe(false);
    w.cancel('a'); // the create failed (no room)
    expect(w.reserve('a', t)).toBe(true);
    w.release('9999'); // unknown code: harmless
  });

  it('in-flight creates count (parallel creates cannot get past it)', () => {
    const w = new WaitingRooms(3);
    expect(Array.from({ length: 10 }, () => w.reserve('k', 5)).filter(Boolean)).toHaveLength(3);
  });

  it('a place frees itself when the room would have expired (10 min), even without release', () => {
    const w = new WaitingRooms(3);
    for (const code of ['0001', '0002', '0003']) {
      w.reserve('a', 0);
      w.bind('a', code, 0);
    }
    expect(w.reserve('a', ROOM_WAIT_MS - 1)).toBe(false);
    expect(w.reserve('a', ROOM_WAIT_MS)).toBe(true);
    expect(w.size).toBe(1);
  });

  it('a code taken over by a new room belongs to its new creator only', () => {
    const w = new WaitingRooms(3);
    w.reserve('a', 0);
    w.bind('a', '0042', 0);
    w.reserve('b', 1);
    w.bind('b', '0042', 1); // the old room was deleted, the code is used again
    w.release('0042');
    for (let k = 0; k < 2; k++) expect(w.reserve('a', 2)).toBe(true);
    expect(w.reserve('a', 2)).toBe(true); // a's old entry was dropped when b took the code
    expect(w.reserve('a', 2)).toBe(false);
    expect(w.reserve('b', 2)).toBe(true);
  });

  it('hard size cap: the oldest clients are forgotten first', () => {
    const w = new WaitingRooms(3, ROOM_WAIT_MS, 100);
    for (let k = 0; k < 300; k++) w.reserve(`k${k}`, k);
    expect(w.size).toBeLessThanOrEqual(100);
  });

  it("SCRUM-437 review #1/#2: Start pauses a place (counts nothing, remembers the client); the creator's Play again re-takes it with the limit checked", () => {
    const w = new WaitingRooms(3);
    w.reserve('a', 0);
    w.bind('a', '0001', 0);
    w.pause('0001', 100); // Start
    for (const code of ['0002', '0003']) {
      expect(w.reserve('a', 100)).toBe(true);
      w.bind('a', code, 100);
    }
    expect(w.reserve('a', 100)).toBe(true); // paused does not count: a 3rd place is free
    w.cancel('a');
    // the Play again takes the paused place back (for client a, whatever key is passed)
    expect(w.rewait('0001', 'other', 200)).toBe(true);
    expect(w.reserve('a', 200)).toBe(false);
    expect(w.reserve('other', 200)).toBe(true);
    // repeated: already waiting, nothing more taken
    expect(w.rewait('0001', 'a', 200)).toBe(true);
    // over the limit: refused, nothing taken, still paused (a later Play again may work)
    w.pause('0001', 300);
    expect(w.reserve('a', 300)).toBe(true);
    w.bind('a', '0004', 300);
    expect(w.rewait('0001', 'a', 300)).toBe(false);
    w.release('0004');
    expect(w.rewait('0001', 'a', 300)).toBe(true);
    // a fresh 10 min from the Play again: the older places are gone by then, this one counts
    for (let k = 0; k < 2; k++) expect(w.reserve('a', 300 + ROOM_WAIT_MS - 1)).toBe(true);
    expect(w.reserve('a', 300 + ROOM_WAIT_MS - 1)).toBe(false);
  });

  it("SCRUM-437 review #1/#2: a room the Guard does not know (restarted, or the paused place expired) counts for the creator's key; no key = nothing to count", () => {
    const w = new WaitingRooms(2);
    for (const code of ['0001', '0002']) {
      w.reserve('a', 0);
      w.bind('a', code, 0);
    }
    expect(w.rewait('0009', 'a', 1)).toBe(false); // unknown room, client a is full
    expect(w.rewait('0009', 'b', 1)).toBe(true); // client b has room
    expect(w.reserve('b', 1)).toBe(true);
    expect(w.reserve('b', 1)).toBe(false);
    expect(w.rewait('0010', null, 1)).toBe(true); // local no-limits server
    // a paused place older than 10 min is forgotten: the key passed counts instead
    w.pause('0001', 5);
    expect(w.rewait('0001', 'c', 5 + ROOM_WAIT_MS)).toBe(true);
    expect(w.reserve('c', 5 + ROOM_WAIT_MS)).toBe(true);
    expect(w.reserve('c', 5 + ROOM_WAIT_MS)).toBe(false);
    // release forgets a paused place too (room deleted): the code belongs to nobody then
    w.pause('0009', 10);
    w.release('0009');
    expect(w.rewait('0009', 'd', 10)).toBe(true);
    expect(w.reserve('d', 10)).toBe(true);
    expect(w.reserve('d', 10)).toBe(false);
  });
});

describe('SCRUM-368 crfix3: local no-limits switch (Playwright rooms server only)', () => {
  const on = { ROOMS_ENV: 'preview' as const, ROOMS_LOCAL_NO_LIMITS: '1' };
  it('is on only with preview + ROOMS_LOCAL_NO_LIMITS=1 + a loopback client', () => {
    for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1', ' 127.0.0.1 '])
      expect(limitsOff(on, ip)).toBe(true);
  });

  it('never for a non-loopback or missing address (local wrangler dev always sets 127.0.0.1)', () => {
    for (const ip of [
      '203.0.113.7',
      '127.0.0.2',
      '10.0.0.1',
      '::2',
      '2001:db8::1',
      '',
      'unknown',
      null,
    ])
      expect(limitsOff(on, ip)).toBe(false);
  });

  it('never without the var or with another value', () => {
    for (const val of [undefined, '', '0', 'true', '1 ', 'yes'])
      expect(limitsOff({ ROOMS_ENV: 'preview', ROOMS_LOCAL_NO_LIMITS: val }, '127.0.0.1')).toBe(
        false,
      );
    expect(limitsOff({ ROOMS_ENV: 'preview' }, '127.0.0.1')).toBe(false);
  });

  it('never on live, even with the var and a loopback client', () => {
    expect(limitsOff({ ROOMS_ENV: 'live', ROOMS_LOCAL_NO_LIMITS: '1' }, '127.0.0.1')).toBe(false);
    expect(limitsOff({ ROOMS_ENV: 'live', ROOMS_LOCAL_NO_LIMITS: '1' }, '::1')).toBe(false);
  });
});
