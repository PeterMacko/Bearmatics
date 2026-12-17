// SCRUM-371 (code review of SCRUM-368): the rooms Worker and the Room/Guard Durable Objects
// with fake Cloudflare parts (sockets, storage, namespaces), in Node. Covers the wrong-join
// limiter race (S1), no storage writes for no-op messages + the per-socket message limit (S2),
// the create limit and fast expiry of abandoned waiting rooms (S3), and the stripped internal
// header (S8).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSE,
  ROOMS_PROTOCOL_VERSION,
  ROOM_CREATOR_GONE_MS,
  ROOM_WAIT_MS,
  WAITING_ROOMS_PER_CLIENT,
} from '../shared/roomsProtocol';
import { PEXESO_SETS, SET_PICTURES } from '../src/logic/pexeso';
import { TAP_GAP_MS } from '../src/tapGuard';
import {
  codeOf,
  firstMsg,
  load,
  tab,
  tick,
  installFakeRuntime,
  FakeCtx,
  type FakeResponse,
  type FakeWs,
} from './testRuntime';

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

// ------------------------------------------------------------------ tests

it('the Worker module exports only handlers and classes (workerd refuses to start otherwise)', async () => {
  const mod = await import('./index');
  for (const [name, value] of Object.entries(mod)) {
    const ok = typeof value === 'function' || (name === 'default' && typeof value === 'object');
    expect(ok, name).toBe(true);
  }
});

describe('S1: wrong-join limiter holds against parallel joins', () => {
  it('50 wrong joins sent at once: at most 20 reach a room, the rest get slow-down', async () => {
    const w = await load();
    const res = await Promise.all(
      Array.from({ length: 50 }, (_, k) => w.call(`op=join&code=${String(5000 + k)}&tab=${tab()}`)),
    );
    const reasons = res.map(firstMsg);
    expect(w.roomCalls()).toBeLessThanOrEqual(20);
    expect(reasons.filter((r) => r === 'no-game')).toHaveLength(20);
    expect(reasons.filter((r) => r === 'slow-down')).toHaveLength(30);
  });

  it('right codes do not use up the budget (refunded)', async () => {
    const w = await load();
    const created = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`);
    const code = (created.webSocket!.got[0] as unknown as { s: { code: string } }).s.code;
    for (let k = 0; k < 30; k++) {
      // a full room (seats 2-4 taken by the first three) is a real room, not a guess
      const r = await w.call(`op=join&code=${code}&tab=${tab()}`);
      expect(firstMsg(r)).toBe(k < 3 ? 'state' : 'full');
    }
    const wrong = await w.call(`op=join&code=${code === '0001' ? '0002' : '0001'}&tab=${tab()}`);
    expect(firstMsg(wrong)).toBe('no-game');
  });
});

describe('S8: the internal result header never reaches the browser', () => {
  it('join and create answers carry no x-room-result', async () => {
    const w = await load();
    const created = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`);
    expect(created.status).toBe(101);
    expect(created.headers.get('x-room-result')).toBeNull();
    const wrong = await w.call(`op=join&code=0001&tab=${tab()}`);
    expect(firstMsg(wrong)).toBe('no-game');
    expect(wrong.headers.get('x-room-result')).toBeNull();
  });
});

/** Start a game and leave its waiting room right away (Start, Back): frees the waiting place. */
async function createAndLeave(w: Awaited<ReturnType<typeof load>>, ip?: string) {
  const r = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`, ip);
  if (firstMsg(r) !== 'state') return firstMsg(r);
  const { room, ctx } = w.rooms.get(codeOf(r))!;
  await room.webSocketMessage(ctx.sockets.at(-1) as never, JSON.stringify({ v, t: 'leave' }));
  return 'state';
}

describe('S3: room creation is limited', () => {
  it('re-review #3: more than 30 creates a minute from one client get slow-down; others are not affected', async () => {
    const w = await load();
    const res = [];
    for (let k = 0; k < 32; k++) res.push(await createAndLeave(w));
    expect(res.slice(0, 30)).toEqual(Array(30).fill('state'));
    expect(res.slice(30)).toEqual(['slow-down', 'slow-down']);
    const other = await w.call(
      `op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`,
      '198.51.100.9',
    );
    expect(firstMsg(other)).toBe('state');
  });

  it('parallel creates cannot get past the limits either (10 waiting rooms at a time)', async () => {
    const w = await load();
    const res = await Promise.all(
      Array.from({ length: 30 }, () =>
        w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`),
      ),
    );
    expect(res.map(firstMsg).filter((t) => t === 'state')).toHaveLength(10);
  });

  it('tries at most 8 codes when codes are taken', async () => {
    const w = await load();
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.4242);
    const cryptoSpy = vi
      .spyOn(crypto, 'getRandomValues')
      .mockImplementation(((a: Uint32Array) => a.fill(Math.floor(0.42425 * 2 ** 32))) as never); // always code 4242
    expect(
      firstMsg(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`)),
    ).toBe('state');
    const before = w.roomCalls();
    const second = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`);
    expect(firstMsg(second)).toBe('bad');
    expect(w.roomCalls() - before).toBeLessThanOrEqual(8);
    spy.mockRestore();
    cryptoSpy.mockRestore();
  });
});

/** A started room with 2 seats connected (seat 1 pressed Start); returns the server-side sockets. */
async function startedRoom() {
  const w = await load();
  const a = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`);
  const code = (a.webSocket!.got[0] as unknown as { s: { code: string } }).s.code;
  const b = await w.call(`op=join&code=${code}&tab=${tab()}`);
  expect(firstMsg(b)).toBe('state');
  const { room, ctx } = w.rooms.get(code)!;
  const [s1, s2] = ctx.sockets;
  await room.webSocketMessage(s1 as never, JSON.stringify({ v, t: 'start' }));
  expect((room as unknown as { state: { phase: string } }).state.phase).toBe('playing');
  return { w, room, ctx, s1, s2, a, b };
}

describe('S2: messages that change nothing write nothing; message flood is limited', () => {
  it('illegal flips, repeated again, pings and junk cause 0 storage writes', async () => {
    const { room, ctx, s2 } = await startedRoom();
    const writes = ctx.storage.writes;
    for (let k = 0; k < 15; k++) {
      // seat 1 is on turn: seat 2's taps are ignored
      await room.webSocketMessage(s2 as never, JSON.stringify({ v, t: 'flip', i: k % 12 }));
      await room.webSocketMessage(s2 as never, JSON.stringify({ v, t: 'again' }));
      await room.webSocketMessage(s2 as never, JSON.stringify({ v, t: 'flip', i: 99 }));
      await room.webSocketMessage(s2 as never, 'junk');
    }
    expect(ctx.storage.writes).toBe(writes);
  });

  it('a legal flip still writes and reaches both players', async () => {
    const { room, ctx, s1, s2 } = await startedRoom();
    const writes = ctx.storage.writes;
    const before = s2.sent.length;
    await room.webSocketMessage(s1 as never, JSON.stringify({ v, t: 'flip', i: 0 }));
    expect(ctx.storage.writes).toBeGreaterThan(writes);
    expect(s2.sent.length).toBe(before + 1);
  });

  it('more than 20 messages a second: the rest are ignored', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const { room, s1 } = await startedRoom();
    vi.setSystemTime(Date.now() + 1000); // a new second (Start was a message too)
    const before = s1.sent.length;
    for (let k = 0; k < 50; k++) {
      await room.webSocketMessage(s1 as never, JSON.stringify({ v, t: 'ping', c: k }));
    }
    expect(s1.sent.length - before).toBe(20);
    expect(s1.closedWith).toBeUndefined();
    vi.setSystemTime(Date.now() + 1000);
    await room.webSocketMessage(s1 as never, JSON.stringify({ v, t: 'ping', c: 99 }));
    expect(s1.sent.length - before).toBe(21);
  });

  it('a sustained flood closes the socket as bad (the app shows "can\'t connect")', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const { room, s2 } = await startedRoom();
    for (let sec = 0; sec < 4 && s2.closedWith === undefined; sec++) {
      for (let k = 0; k < 40; k++) {
        await room.webSocketMessage(s2 as never, JSON.stringify({ v, t: 'flip', i: 1 }));
      }
      vi.setSystemTime(Date.now() + 1000);
    }
    expect(s2.closedWith).toBe(CLOSE.bad);
    expect(s2.sent.map((s) => JSON.parse(s).t)).toContain('bad');
  });

  it('normal play (a few messages a second) is never limited', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const { room, s1 } = await startedRoom();
    for (let k = 0; k < 120; k++) {
      await room.webSocketMessage(s1 as never, JSON.stringify({ v, t: 'ping', c: k }));
      vi.setSystemTime(Date.now() + 100);
    }
    expect(s1.closedWith).toBeUndefined();
  });
});

describe("re-review #2: the creator's phone sleeps while the code is shown", () => {
  it('the code stays: the friend joins after 5 min, the game starts, the creator comes back to seat 1', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const w = await load();
    const creator = tab();
    const a = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${creator}`);
    const code = codeOf(a);
    const { room, ctx } = w.rooms.get(code)!;
    const [s1] = ctx.sockets;
    vi.setSystemTime(Date.now() + 30_000); // the phone locks: its socket closes
    s1.readyState = 3;
    await room.webSocketClose(s1 as never, 1006);
    expect(ctx.storage.alarm).toBe(1_800_000_000_000 + ROOM_WAIT_MS);
    vi.setSystemTime(Date.now() + 5 * 60_000);
    await room.alarm(); // nothing is due yet
    const friend = await w.call(`op=join&code=${code}&tab=${tab()}`);
    expect(firstMsg(friend)).toBe('state');
    expect(friend.webSocket!.got[0]).toMatchObject({ s: { phase: 'waiting', you: 2 } });
    vi.setSystemTime(Date.now() + 60_000);
    const back = await w.call(`op=join&code=${code}&tab=${creator}`);
    expect(back.webSocket!.got[0]).toMatchObject({
      t: 'state',
      s: {
        phase: 'waiting',
        you: 1,
        seats: [
          { seat: 1, presence: 'here' },
          { seat: 2, presence: 'here' },
        ],
      },
    });
    // the creator starts: the game begins for both
    const s1back = ctx.sockets.find((s) => s.tags.includes('s1') && s.readyState === 1)!;
    await room.webSocketMessage(s1back as never, JSON.stringify({ v, t: 'start' }));
    expect(friend.webSocket!.got.at(-1)).toMatchObject({
      s: { phase: 'playing' },
      ev: { k: 'start' },
    });
  });

  it('nobody joined: the code is gone after 10 min (as before)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const w = await load();
    const a = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`);
    const code = codeOf(a);
    const { room, ctx } = w.rooms.get(code)!;
    ctx.sockets[0].readyState = 3;
    await room.webSocketClose(ctx.sockets[0] as never, 1006);
    vi.setSystemTime(1_800_000_000_000 + ROOM_WAIT_MS);
    const late = await w.call(`op=join&code=${code}&tab=${tab()}`);
    expect(firstMsg(late)).toBe('expired');
  });
});

describe('re-review #1: at most 10 waiting rooms per client at a time', () => {
  it('the 11th create gets slow-down until one is joined, left or expired; others not affected', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const w = await load();
    const codes = [];
    for (let k = 0; k < WAITING_ROOMS_PER_CLIENT; k++) {
      const r = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`);
      expect(firstMsg(r)).toBe('state');
      codes.push(codeOf(r));
    }
    expect(
      firstMsg(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`)),
    ).toBe('slow-down');
    expect(
      firstMsg(
        await w.call(
          `op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`,
          '198.51.100.9',
        ),
      ),
    ).toBe('state');
    // a friend joins the first one: still waiting (place held) until the creator starts
    expect(firstMsg(await w.call(`op=join&code=${codes[0]}&tab=${tab()}`, '192.0.2.5'))).toBe(
      'state',
    );
    expect(
      firstMsg(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`)),
    ).toBe('slow-down');
    const first = w.rooms.get(codes[0])!;
    await first.room.webSocketMessage(
      first.ctx.sockets[0] as never,
      JSON.stringify({ v, t: 'start' }),
    );
    const fourth = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`);
    expect(firstMsg(fourth)).toBe('state');
    expect(
      firstMsg(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`)),
    ).toBe('slow-down');
    // the creator of the second one goes Back (leave): free again
    const { room, ctx } = w.rooms.get(codes[1])!;
    await room.webSocketMessage(ctx.sockets[0] as never, JSON.stringify({ v, t: 'leave' }));
    expect(
      firstMsg(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`)),
    ).toBe('state');
    expect(
      firstMsg(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`)),
    ).toBe('slow-down');
    // 10 min later the unjoined rooms have expired: all places free
    vi.setSystemTime(1_800_000_000_000 + ROOM_WAIT_MS + 1000);
    for (let k = 0; k < WAITING_ROOMS_PER_CLIENT; k++) {
      expect(
        firstMsg(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`)),
      ).toBe('state');
    }
  });

  it('the creator coming back to its own waiting room does not free its place', async () => {
    const w = await load();
    const creators = Array.from({ length: WAITING_ROOMS_PER_CLIENT }, tab);
    const codes = [];
    for (const t of creators)
      codes.push(
        codeOf(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${t}`)),
      );
    const back = await w.call(`op=join&code=${codes[0]}&tab=${creators[0]}`);
    expect(back.webSocket!.got[0]).toMatchObject({ s: { phase: 'waiting', you: 1 } });
    expect(
      firstMsg(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`)),
    ).toBe('slow-down');
  });

  it('a create that failed (codes taken, room error) does not hold a place or a create', async () => {
    const w = await load();
    const get = w.env.ROOM.get;
    w.env.ROOM.get = () => ({
      fetch: async () => {
        throw new Error('Durable Object reset');
      },
    });
    for (let k = 0; k < 5; k++) {
      await expect(
        w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`),
      ).rejects.toThrow();
    }
    w.env.ROOM.get = get;
    for (let k = 0; k < 3; k++) {
      expect(
        firstMsg(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`)),
      ).toBe('state');
    }
  });
});

describe('re-review #5: only real wrong codes count', () => {
  it('room calls that throw or answer with an error are refunded', async () => {
    const w = await load();
    const get = w.env.ROOM.get;
    let mode: 'throw' | 'error' = 'throw';
    w.env.ROOM.get = () => ({
      fetch: async () => {
        await tick();
        if (mode === 'throw') throw new Error('Durable Object overloaded');
        return new Response('internal error', { status: 500 });
      },
    });
    for (let k = 0; k < 25; k++) {
      await expect(w.call(`op=join&code=1234&tab=${tab()}`)).rejects.toThrow();
    }
    mode = 'error';
    for (let k = 0; k < 25; k++) await w.call(`op=join&code=1234&tab=${tab()}`);
    w.env.ROOM.get = get;
    // the whole budget of 20 wrong codes is still there
    for (let k = 0; k < 20; k++) {
      expect(firstMsg(await w.call(`op=join&code=${String(7000 + k)}&tab=${tab()}`))).toBe(
        'no-game',
      );
    }
    expect(firstMsg(await w.call(`op=join&code=7999&tab=${tab()}`))).toBe('slow-down');
  });

  it('coming back to an own seat (known tab, live room) never counts', async () => {
    const { w, a } = await startedRoom();
    const code = codeOf(a);
    const seat1 = w.rooms.get(code)!.room as unknown as { state: { seats: { tab: string }[] } };
    for (let k = 0; k < 30; k++) {
      const r = await w.call(`op=join&code=${code}&tab=${seat1.state.seats[0].tab}`);
      expect(r.webSocket!.got[0]).toMatchObject({ t: 'state', s: { you: 1 } });
    }
    for (let k = 0; k < 20; k++) {
      expect(firstMsg(await w.call(`op=join&code=${String(8000 + k)}&tab=${tab()}`))).toBe(
        'no-game',
      );
    }
  });
});

describe('SCRUM-368 crfix3: local no-limits switch (parallel Playwright workers share 127.0.0.1)', () => {
  const LOOP = '127.0.0.1';
  const creates = (w: Awaited<ReturnType<typeof load>>, ip: string, n = 40) =>
    Promise.all(
      Array.from({ length: n }, () =>
        w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`, ip),
      ),
    );

  it('preview + ROOMS_LOCAL_NO_LIMITS=1 + loopback: no waiting cap, no create or wrong-join limit', async () => {
    const w = await load();
    (w.env as Record<string, unknown>).ROOMS_LOCAL_NO_LIMITS = '1';
    // wrong joins first (no room exists yet, so every code is wrong)
    const wrong = await Promise.all(
      Array.from({ length: 50 }, (_, k) =>
        w.call(`op=join&code=${String(5000 + k)}&tab=${tab()}`, LOOP),
      ),
    );
    expect(wrong.map(firstMsg).filter((t) => t === 'no-game')).toHaveLength(50);
    for (const ip of [LOOP, '::1']) {
      const res = await creates(w, ip);
      expect(res.map(firstMsg).filter((t) => t === 'state')).toHaveLength(40);
    }
  });

  it('the same var does nothing for a non-loopback client (limits hold)', async () => {
    const w = await load();
    (w.env as Record<string, unknown>).ROOMS_LOCAL_NO_LIMITS = '1';
    const res = await creates(w, '203.0.113.7');
    expect(res.map(firstMsg).filter((t) => t === 'state')).toHaveLength(WAITING_ROOMS_PER_CLIENT);
  });

  it('without the var (deployed preview, npm run rooms:dev) loopback clients get the limits', async () => {
    const w = await load();
    // wrong joins first (no room exists yet, so every code is wrong)
    const wrong = await Promise.all(
      Array.from({ length: 50 }, (_, k) =>
        w.call(`op=join&code=${String(5000 + k)}&tab=${tab()}`, LOOP),
      ),
    );
    expect(wrong.map(firstMsg).filter((t) => t === 'slow-down')).toHaveLength(30);
    const res = await creates(w, LOOP);
    expect(res.map(firstMsg).filter((t) => t === 'state')).toHaveLength(WAITING_ROOMS_PER_CLIENT);
  });

  it('never on live, even with the var and a loopback client', async () => {
    const w = await load();
    Object.assign(w.env as Record<string, unknown>, {
      ROOMS_ENV: 'live',
      ROOMS_LOCAL_NO_LIMITS: '1',
    });
    const res = await Promise.all(
      Array.from(
        { length: 30 },
        () =>
          w.mod.default.fetch(
            new Request(
              `https://rooms.test/ws?v=${v}&op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`,
              {
                headers: {
                  Upgrade: 'websocket',
                  Origin: 'https://bearmatics.pro22.workers.dev',
                  'CF-Connecting-IP': LOOP,
                },
              },
            ),
            w.env as never,
          ) as unknown as Promise<FakeResponse>,
      ),
    );
    expect(res.map(firstMsg).filter((t) => t === 'state')).toHaveLength(WAITING_ROOMS_PER_CLIENT);
  });
});

describe('SCRUM-385: Play again pressed by both players at once', () => {
  type Card = { cards: readonly number[]; found: readonly boolean[] };
  type Inner = { state: { turn: 1 | 2; phase: string; game: Card } };

  /** A started room of `size` pictures; returns the server-side sockets. */
  async function room(size: 6 | 15) {
    const w = await load();
    const a = await w.call(`op=create&game=pexeso&public=0&size=${size}&set=classic&tab=${tab()}`);
    const b = await w.call(`op=join&code=${codeOf(a)}&tab=${tab()}`);
    expect(firstMsg(b)).toBe('state');
    const { room, ctx } = w.rooms.get(codeOf(a))!;
    const [s1, s2] = ctx.sockets;
    const inner = room as unknown as Inner;
    const msg = (ws: FakeWs, m: object) =>
      room.webSocketMessage(ws as never, JSON.stringify({ v, ...m }));
    await msg(s1, { t: 'start' });
    vi.setSystemTime(Date.now() + 1000); // a new second for the message limit
    /** The player on turn finds every pair in a row, `gapMs` apart (no misses, no alarms). */
    const sweep = async (gapMs: number) => {
      const by = inner.state.turn === 1 ? s1 : s2;
      const { cards } = inner.state.game;
      for (let i = 0; i < cards.length; i++) {
        const g = inner.state.game;
        if (g.found[i]) continue;
        const j = g.cards.findIndex((p, k) => k !== i && p === g.cards[i]);
        for (const k of [i, j]) {
          await msg(by, { t: 'flip', i: k });
          vi.setSystemTime(Date.now() + gapMs);
        }
      }
      return by;
    };
    return { room, inner, s1, s2, msg, sweep };
  }
  /** Events the server sent on its end `ws` of a player's socket. */
  const evs = (ws: FakeWs) =>
    ws.sent
      .map((s) => JSON.parse(s) as unknown)
      .map((m) => (m as unknown as { ev?: { k: string } }).ev?.k)
      .filter(Boolean);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
  });

  it('both again messages handled at the same time: one waiting room with both ready; Start: exactly one new game reaches both', async () => {
    const r = await room(6);
    await r.sweep(300);
    expect(r.inner.state.phase).toBe('ended');
    await Promise.all([r.msg(r.s1, { t: 'again' }), r.msg(r.s2, { t: 'again' })]);
    expect(r.inner.state.phase).toBe('waiting');
    await Promise.all([r.msg(r.s1, { t: 'start' }), r.msg(r.s1, { t: 'start' })]);
    expect(r.inner.state.phase).toBe('playing');
    for (const ws of [r.s1, r.s2]) expect(evs(ws).filter((k) => k === 'start')).toHaveLength(2);
  });

  it("the app's fastest taps (one card per TAP_GAP_MS.card) win a 15-picture game in one streak and Play again still works", async () => {
    const r = await room(15);
    await r.sweep(TAP_GAP_MS.card);
    expect(r.inner.state.phase).toBe('ended');
    await Promise.all([r.msg(r.s1, { t: 'again' }), r.msg(r.s2, { t: 'again' })]);
    await r.msg(r.s1, { t: 'start' });
    for (const ws of [r.s1, r.s2]) expect(evs(ws).filter((k) => k === 'start')).toHaveLength(2);
  });

  it('why the unpaced probe lost Play again: the 21st message of one socket within a second is ignored (anti-spam), Play again included', async () => {
    const r = await room(15);
    // 10 pairs in one second (20 messages), as the scripted player did at ~30 ms per flip on live
    const by = r.inner.state.turn === 1 ? r.s1 : r.s2;
    const g = r.inner.state.game;
    const done = new Set<number>();
    for (let i = 0; done.size < 20; i++) {
      if (done.has(i)) continue;
      const j = g.cards.findIndex((p, k) => k !== i && p === g.cards[i]);
      for (const k of [i, j]) {
        await r.msg(by, { t: 'flip', i: k });
        done.add(k);
      }
    }
    expect(evs(by).filter((k) => k === 'pair')).toHaveLength(10);
    const before = by.sent.length;
    await r.msg(by, { t: 'flip', i: g.cards.findIndex((_, k) => !done.has(k)) });
    expect(by.sent.length).toBe(before); // dropped: no answer at all
    // a second later the same player is heard again
    vi.setSystemTime(Date.now() + 1000);
    await r.msg(by, { t: 'flip', i: g.cards.findIndex((_, k) => !done.has(k)) });
    expect(by.sent.length).toBe(before + 1);
  });
});

describe('SCRUM-391: protocol 3, the card set in create and in every state message', () => {
  type Inner = {
    state: { settings: { set?: string }; game: { cards: readonly string[] } | null };
  };
  const stateOf = (r: FakeResponse) =>
    r.webSocket!.got.find((m) => m.t === 'state') as unknown as {
      s: { settings: { set: string } };
    };

  it('the creator picks the set: both seats get it in every state; the board is only its pictures', async () => {
    for (const set of PEXESO_SETS) {
      const w = await load();
      const a = await w.call(`op=create&game=pexeso&public=0&size=10&set=${set}&tab=${tab()}`);
      expect(firstMsg(a)).toBe('state');
      expect(stateOf(a).s.settings.set).toBe(set);
      const b = await w.call(`op=join&code=${codeOf(a)}&tab=${tab()}`);
      expect(firstMsg(b)).toBe('state');
      const { room, ctx } = w.rooms.get(codeOf(a))!;
      await room.webSocketMessage(ctx.sockets[0] as never, JSON.stringify({ v, t: 'start' }));
      const inner = room as unknown as Inner;
      expect(inner.state.settings.set).toBe(set);
      const cards = inner.state.game!.cards;
      expect(cards).toHaveLength(20);
      for (const p of cards) expect(SET_PICTURES[set]).toContain(p);
      // what each seat's socket received since: every state carries the set
      for (const ws of ctx.sockets) {
        const states = ws.sent.map((m) => JSON.parse(m)).filter((m) => m.t === 'state');
        expect(states.length).toBeGreaterThan(0);
        for (const m of states) expect(m.s.settings).toEqual({ size: 10, set });
      }
      // stored with the room
      expect((ctx.storage.data.get('s') as { settings: unknown }).settings).toEqual({
        size: 10,
        set,
      });
    }
  });

  it('a create without a known set is refused as bad before any room is touched (and does not count)', async () => {
    const w = await load();
    for (const bad of [
      '',
      '&set=',
      '&set=Classic',
      `&set=${PEXESO_SETS[1].toUpperCase()}`,
      '&set=animals',
      '&set=classic&set=classic',
    ]) {
      const r = await w.call(`op=create&game=pexeso&public=0&size=6${bad}&tab=${tab()}`);
      expect(firstMsg(r), bad).toBe('bad');
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.bad);
    }
    expect(w.roomCalls()).toBe(0);
    // none of them took a waiting place or a create of this minute
    for (let k = 0; k < WAITING_ROOMS_PER_CLIENT; k++)
      expect(
        firstMsg(await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`)),
      ).toBe('state');
  });

  it('an app of protocol 2 gets the version answer ("update"), for create and join', async () => {
    const w = await load();
    for (const query of [
      `op=create&game=pexeso&public=0&size=6&tab=${tab()}`,
      `op=join&code=1234&tab=${tab()}`,
    ]) {
      const r = (await w.mod.default.fetch(
        new Request(`https://rooms.test/ws?v=2&${query}`, {
          headers: { Upgrade: 'websocket', Origin: 'http://localhost:5173' },
        }),
        w.env as never,
      )) as unknown as FakeResponse;
      expect(firstMsg(r)).toBe('version');
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.version);
    }
    expect(w.roomCalls()).toBe(0);
  });

  it('SCRUM-437: a room stored by protocol 4 is deleted cleanly on wake: its sockets get version, the next join no-game', async () => {
    const w = await load();
    const code = '4321';
    const t1 = tab();
    const ctx = new FakeCtx();
    // a v4 room (2-tuples) with an open (hibernated) v4 socket and a pending alarm
    ctx.storage.data.set('s', {
      code,
      size: 6,
      set: 'classic',
      public: true,
      created: Date.now(),
      phase: 'playing',
      tabs: [t1, tab()],
      game: null,
      turn: 1,
      scores: [0, 0],
      closeAt: null,
      again: [false, false],
      present: [true, true],
      awaySince: [null, null],
      left: [false, false],
      emptySince: null,
    });
    ctx.storage.alarm = Date.now() + 1000;
    const pair = new (
      globalThis as unknown as { WebSocketPair: new () => FakeWs[] }
    ).WebSocketPair();
    ctx.acceptWebSocket(pair[1], ['s1']);
    pair[1].serializeAttachment({ seat: 1 });
    const room = new w.mod.Room(ctx as never, w.env as never);
    w.rooms.set(code, { ctx, room });
    await ctx.ready;
    expect(pair[0].got).toEqual([{ v, t: 'version' }]);
    expect(pair[1].closedWith).toBe(CLOSE.version);
    expect(ctx.storage.data.size).toBe(0);
    expect(ctx.storage.alarm).toBeNull();
    expect(w.lobbyCalls).toContain('remove');
    // a v5 join with the old creator's tab id: the room is gone
    expect(firstMsg(await w.call(`op=join&code=${code}&tab=${t1}`))).toBe('no-game');
    // its alarm (if Cloudflare still fires it) does nothing bad
    await room.alarm();
    expect(ctx.storage.data.size).toBe(0);
  });
});

describe('SCRUM-437: 2-4 seats through the Worker (protocol 5)', () => {
  const LOOK = 'look=7.0.5.1.3';
  type Msg = { t: string; s?: Record<string, unknown>; ev?: unknown };
  const states = (r: FakeResponse) => r.webSocket!.got as unknown as Msg[];
  const last = (r: FakeResponse) => states(r).at(-1)!;

  it('join order, looks, 5th = full, parallel joins take distinct seats; nothing but seats/looks/presence/pairs/ready', async () => {
    const w = await load();
    const creatorTab = tab();
    const a = await w.call(
      `op=create&game=pexeso&public=0&size=6&set=classic&tab=${creatorTab}&${LOOK}`,
    );
    const code = codeOf(a);
    // 6 joins at once (stubs await a tick: they interleave): 3 seats left
    const tabs = Array.from({ length: 6 }, tab);
    const res = await Promise.all(
      tabs.map((t, k) =>
        w.call(`op=join&code=${code}&tab=${t}${k === 0 ? `&${LOOK}` : ''}`, `192.0.2.${k + 1}`),
      ),
    );
    expect(res.map(firstMsg).filter((t) => t === 'state')).toHaveLength(3);
    expect(res.map(firstMsg).filter((t) => t === 'full')).toHaveLength(3);
    const yous = res
      .filter((r) => firstMsg(r) === 'state')
      .map((r) => (states(r)[0].s as { you: number }).you)
      .sort();
    expect(yous).toEqual([2, 3, 4]);
    // exact message and snapshot keys (AC9); seat keys only seat/look/presence/pairs/ready
    const m = last(a) as Record<string, unknown> & { s: Record<string, unknown> };
    expect(Object.keys(m).sort()).toEqual(['ev', 'now', 's', 't', 'v']);
    expect(Object.keys(m.s)).toEqual([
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
    const seats = m.s.seats as Record<string, unknown>[];
    expect(seats.map((x) => x.seat)).toEqual([1, 2, 3, 4]);
    for (const x of seats)
      expect(Object.keys(x)).toEqual(['seat', 'look', 'presence', 'pairs', 'ready', 'race']);
    expect(seats[0].look).toEqual({ fur: 7, background: 0, head: 5, neck: 1, eyes: 3 });
    expect(Object.keys(seats[0].look as object)).toEqual([
      'fur',
      'background',
      'head',
      'neck',
      'eyes',
    ]);
    // no tab id, address or anything else ever reaches a client
    const all = JSON.stringify([a, ...res].flatMap((r) => r.webSocket!.got));
    for (const t of [creatorTab, ...tabs]) expect(all).not.toContain(t);
    expect(all).not.toMatch(/192\.0\.2|203\.0|tab"|"ip|name/);
  });

  it('a look out of range (or repeated) is bad before any room is touched; it does not count', async () => {
    const w = await load();
    for (const bad of ['look=8.0.0.0.0', 'look=1.0.0.0', 'look=01.0.0.0.0', `${LOOK}&${LOOK}`]) {
      const r = await w.call(
        `op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}&${bad}`,
      );
      expect(firstMsg(r), bad).toBe('bad');
      const j = await w.call(`op=join&code=1234&tab=${tab()}&${bad}`);
      expect(firstMsg(j), bad).toBe('bad');
    }
    expect(w.roomCalls()).toBe(0);
  });

  it('start: from seat 2 ignored (no write); from seat 1 with 4: playing; then joins are full; a rejoin keeps its seat', async () => {
    const w = await load();
    const a = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`);
    const code = codeOf(a);
    const t2 = tab();
    const joins = [await w.call(`op=join&code=${code}&tab=${t2}`)];
    for (let k = 0; k < 2; k++) joins.push(await w.call(`op=join&code=${code}&tab=${tab()}`));
    const { room, ctx } = w.rooms.get(code)!;
    const ws = (seat: number) =>
      ctx.sockets.find((s) => s.tags.includes(`s${seat}`) && s.readyState === 1)!;
    const writes = ctx.storage.writes;
    const sent = joins[0].webSocket!.got.length;
    await room.webSocketMessage(ws(2) as never, JSON.stringify({ v, t: 'start' }));
    expect(ctx.storage.writes).toBe(writes);
    expect(joins[0].webSocket!.got.length).toBe(sent);
    await room.webSocketMessage(ws(1) as never, JSON.stringify({ v, t: 'start' }));
    for (const r of [a, ...joins])
      expect(last(r)).toMatchObject({ s: { phase: 'playing', turn: 1 }, ev: { k: 'start' } });
    expect(firstMsg(await w.call(`op=join&code=${code}&tab=${tab()}`))).toBe('full');
    const back = await w.call(`op=join&code=${code}&tab=${t2}`);
    expect(last(back)).toMatchObject({ s: { you: 2, phase: 'playing' } });
  });

  it('a seat not ready at Start (did not press Play again) gets full and its socket closes', async () => {
    const w = await load();
    const a = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`);
    const code = codeOf(a);
    const b = await w.call(`op=join&code=${code}&tab=${tab()}`);
    const c = await w.call(`op=join&code=${code}&tab=${tab()}`);
    const { room, ctx } = w.rooms.get(code)!;
    type Inner = {
      state: { phase: string; turn: number; game: { cards: string[]; found: boolean[] } };
    };
    const inner = room as unknown as Inner;
    const ws = (seat: number) =>
      ctx.sockets.find((s) => s.tags.includes(`s${seat}`) && s.readyState === 1)!;
    const msg = (seat: number, m: object) =>
      room.webSocketMessage(ws(seat) as never, JSON.stringify({ v, ...m }));
    vi.useFakeTimers({ toFake: ['Date'] });
    await msg(1, { t: 'start' });
    while (inner.state.phase === 'playing') {
      const g = inner.state.game;
      const i = g.found.findIndex((f) => !f);
      const j = g.cards.findIndex((p, k) => k !== i && p === g.cards[i]);
      for (const k of [i, j]) {
        await msg(inner.state.turn, { t: 'flip', i: k });
        vi.setSystemTime(Date.now() + 100);
      }
    }
    await msg(2, { t: 'again' });
    await msg(1, { t: 'again' });
    expect(last(c)).toMatchObject({ s: { phase: 'waiting' }, ev: { k: 'again', seat: 1 } });
    await msg(1, { t: 'start' });
    expect(last(b)).toMatchObject({ s: { phase: 'playing' } });
    expect(c.webSocket!.got.at(-1)).toEqual({ v, t: 'full' });
    expect(c.webSocket!.peer!.closedWith).toBe(CLOSE.full);
    expect((last(b).s as { seats: { seat: number }[] }).seats.map((x) => x.seat)).toEqual([1, 2]);
  });

  it('review #4: the creator left mid-game: after the end the others keep their end screen 2 min (again = no write, no message), then get cancelled (4008); room wiped', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const w = await load();
    const a = await w.call(`op=create&game=pexeso&public=0&size=6&set=classic&tab=${tab()}`);
    const code = codeOf(a);
    const b = await w.call(`op=join&code=${code}&tab=${tab()}`);
    const c = await w.call(`op=join&code=${code}&tab=${tab()}`);
    const { room, ctx } = w.rooms.get(code)!;
    type Inner = {
      state: { phase: string; turn: number; game: { cards: string[]; found: boolean[] } };
    };
    const inner = room as unknown as Inner;
    const ws = (seat: number) =>
      ctx.sockets.find((s) => s.tags.includes(`s${seat}`) && s.readyState === 1)!;
    const msg = (seat: number, m: object) =>
      room.webSocketMessage(ws(seat) as never, JSON.stringify({ v, ...m }));
    await msg(1, { t: 'start' });
    await msg(1, { t: 'leave' });
    expect(a.webSocket!.peer!.closedWith).toBe(CLOSE.left);
    while (inner.state.phase === 'playing') {
      const g = inner.state.game;
      const i = g.found.findIndex((f) => !f);
      const j = g.cards.findIndex((p, k) => k !== i && p === g.cards[i]);
      for (const k of [i, j]) {
        await msg(inner.state.turn, { t: 'flip', i: k });
        vi.setSystemTime(Date.now() + 100);
      }
    }
    const endedAt = Date.now();
    expect(ctx.storage.alarm).toBeLessThanOrEqual(endedAt + ROOM_CREATOR_GONE_MS);
    const writes = ctx.storage.writes;
    const seen = [b, c].map((r) => r.webSocket!.got.length);
    await msg(2, { t: 'again' });
    await msg(3, { t: 'again' });
    expect(ctx.storage.writes).toBe(writes);
    expect([b, c].map((r) => r.webSocket!.got.length)).toEqual(seen);
    expect(inner.state.phase).toBe('ended');
    // the alarm fires at the end-of-life deadline
    vi.setSystemTime(ctx.storage.alarm!);
    ctx.storage.alarm = null;
    await room.alarm();
    for (const r of [b, c]) {
      expect(r.webSocket!.got.at(-1)).toEqual({ v, t: 'cancelled' });
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.cancelled);
    }
    expect(ctx.storage.data.size).toBe(0);
    expect(ctx.storage.alarm).toBeNull();
  });
});
