// SCRUM-371 (code review of SCRUM-368): the rooms Worker and the Room/Guard Durable Objects
// with fake Cloudflare parts (sockets, storage, namespaces), in Node. Covers the wrong-join
// limiter race (S1), no storage writes for no-op messages + the per-socket message limit (S2),
// the create limit and fast expiry of abandoned waiting rooms (S3), and the stripped internal
// header (S8).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSE,
  ROOMS_PROTOCOL_VERSION,
  ROOM_WAIT_MS,
  WAITING_ROOMS_PER_CLIENT,
} from '../shared/roomsProtocol';
import { PEXESO_SETS, SET_PICTURES } from '../src/logic/pexeso';
import { TAP_GAP_MS } from '../src/tapGuard';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));

const v = ROOMS_PROTOCOL_VERSION;

// ------------------------------------------------------------------ fake Cloudflare runtime

class FakeWs {
  readyState = 1;
  sent: string[] = [];
  closedWith: number | undefined;
  tags: string[] = [];
  private att: unknown;
  peer: FakeWs | null = null;
  accept() {}
  send(t: string) {
    if (this.readyState !== 1) throw new Error('closed');
    this.sent.push(t);
  }
  close(code?: number) {
    if (this.closedWith === undefined) this.closedWith = code ?? 1000;
    this.readyState = 3;
  }
  serializeAttachment(a: unknown) {
    this.att = a;
  }
  deserializeAttachment() {
    return this.att;
  }
  /** Messages the browser end received (sent by the server end). */
  get got(): { t: string }[] {
    return (this.peer?.sent ?? []).map((s) => JSON.parse(s));
  }
}

class FakeResponse {
  status: number;
  headers: Headers;
  webSocket: FakeWs | null;
  constructor(
    _body: unknown,
    init: { status?: number; headers?: HeadersInit; webSocket?: FakeWs },
  ) {
    this.status = init.status ?? 200;
    this.headers = new Headers(init.headers);
    this.webSocket = init.webSocket ?? null;
  }
  static json(body: unknown, init?: { headers?: HeadersInit }) {
    return Object.assign(new FakeResponse(null, { status: 200, ...init }), { body });
  }
}

const RealResponse = globalThis.Response;
beforeEach(() => {
  Object.assign(globalThis, {
    WebSocketPair: class {
      0: FakeWs;
      1: FakeWs;
      constructor() {
        this[0] = new FakeWs();
        this[1] = new FakeWs();
        this[0].peer = this[1];
        this[1].peer = this[0];
      }
    },
    WebSocketRequestResponsePair: class {},
    Response: FakeResponse,
  });
});
afterEach(() => {
  globalThis.Response = RealResponse;
  vi.useRealTimers();
});

class FakeStorage {
  data = new Map<string, unknown>();
  writes = 0;
  alarm: number | null = null;
  async get<T>(k: string) {
    return this.data.get(k) as T | undefined;
  }
  async put(k: string, val: unknown) {
    this.writes++;
    this.data.set(k, structuredClone(val));
  }
  async setAlarm(t: number) {
    this.writes++;
    this.alarm = t;
  }
  async deleteAlarm() {
    this.alarm = null;
  }
  async deleteAll() {
    this.data.clear();
  }
}

class FakeCtx {
  storage = new FakeStorage();
  sockets: FakeWs[] = [];
  setWebSocketAutoResponse() {}
  ready: Promise<void> = Promise.resolve();
  /** Like Cloudflare: no event reaches the object before this finished. */
  blockConcurrencyWhile(fn: () => Promise<void>) {
    this.ready = fn();
    return this.ready;
  }
  acceptWebSocket(ws: FakeWs, tags: string[]) {
    ws.tags = tags;
    this.sockets.push(ws);
  }
  getWebSockets(tag?: string) {
    return this.sockets.filter((w) => !tag || w.tags.includes(tag));
  }
}

const tick = () => new Promise((r) => setTimeout(r, 1));

async function load() {
  const mod = await import('./index');
  const rooms = new Map<string, { room: InstanceType<typeof mod.Room>; ctx: FakeCtx }>();
  let roomCalls = 0;
  const env = {
    ROOMS_ENV: 'preview' as const,
    ROOM: {
      idFromName: (n: string) => n,
      get: (id: string) => ({
        fetch: async (req: Request) => {
          roomCalls++;
          await tick(); // a Durable Object call takes a moment
          let r = rooms.get(id);
          if (!r) {
            const ctx = new FakeCtx();
            r = { ctx, room: new mod.Room(ctx as never, env as never) };
            rooms.set(id, r);
          }
          await r.ctx.ready;
          return r.room.fetch(req);
        },
      }),
    },
    GUARD: undefined as unknown,
  };
  // The Guard as RPC: every call is async and takes a moment, like a real stub.
  const guard = new mod.Guard({} as never, env as never);
  env.GUARD = {
    idFromName: (n: string) => n,
    get: () =>
      new Proxy(
        {},
        {
          get:
            (_t, name: string) =>
            async (...args: unknown[]) => {
              await tick();
              return (guard as unknown as Record<string, (...a: unknown[]) => unknown>)[name](
                ...args,
              );
            },
        },
      ),
  };
  const call = (query: string, ip = '203.0.113.7') =>
    mod.default.fetch(
      new Request(`https://rooms.test/ws?v=${v}&${query}`, {
        headers: {
          Upgrade: 'websocket',
          Origin: 'http://localhost:5173',
          'CF-Connecting-IP': ip,
        },
      }),
      env as never,
    ) as unknown as Promise<FakeResponse>;
  return { mod, env, rooms, call, roomCalls: () => roomCalls };
}

let n = 0;
const tab = () => `tab${String(++n).padStart(13, '0')}`;
const firstMsg = (r: FakeResponse) => r.webSocket!.got[0]?.t;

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
    const created = await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`);
    const code = (created.webSocket!.got[0] as unknown as { s: { code: string } }).s.code;
    for (let k = 0; k < 30; k++) {
      // a full room (seat 2 taken after the first) is a real room, not a guess
      const r = await w.call(`op=join&code=${code}&tab=${tab()}`);
      expect(firstMsg(r)).toBe(k === 0 ? 'state' : 'full');
    }
    const wrong = await w.call(`op=join&code=${code === '0001' ? '0002' : '0001'}&tab=${tab()}`);
    expect(firstMsg(wrong)).toBe('no-game');
  });
});

describe('S8: the internal result header never reaches the browser', () => {
  it('join and create answers carry no x-room-result', async () => {
    const w = await load();
    const created = await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`);
    expect(created.status).toBe(101);
    expect(created.headers.get('x-room-result')).toBeNull();
    const wrong = await w.call(`op=join&code=0001&tab=${tab()}`);
    expect(firstMsg(wrong)).toBe('no-game');
    expect(wrong.headers.get('x-room-result')).toBeNull();
  });
});

/** The code of a create answer. */
const codeOf = (r: FakeResponse) =>
  (r.webSocket!.got[0] as unknown as { s: { code: string } }).s.code;

/** Start a game and leave its waiting room right away (Start, Back): frees the waiting place. */
async function createAndLeave(w: Awaited<ReturnType<typeof load>>, ip?: string) {
  const r = await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`, ip);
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
      `op=create&public=0&size=6&set=classic&tab=${tab()}`,
      '198.51.100.9',
    );
    expect(firstMsg(other)).toBe('state');
  });

  it('parallel creates cannot get past the limits either (10 waiting rooms at a time)', async () => {
    const w = await load();
    const res = await Promise.all(
      Array.from({ length: 30 }, () =>
        w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`),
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
    expect(firstMsg(await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`))).toBe(
      'state',
    );
    const before = w.roomCalls();
    const second = await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`);
    expect(firstMsg(second)).toBe('bad');
    expect(w.roomCalls() - before).toBeLessThanOrEqual(8);
    spy.mockRestore();
    cryptoSpy.mockRestore();
  });
});

/** A room with both seats connected; returns the server-side sockets. */
async function startedRoom() {
  const w = await load();
  const a = await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`);
  const code = (a.webSocket!.got[0] as unknown as { s: { code: string } }).s.code;
  const b = await w.call(`op=join&code=${code}&tab=${tab()}`);
  expect(firstMsg(b)).toBe('state');
  const { room, ctx } = w.rooms.get(code)!;
  const [s1, s2] = ctx.sockets;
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
    const a = await w.call(`op=create&public=0&size=6&set=classic&tab=${creator}`);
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
    expect(friend.webSocket!.got[0]).toMatchObject({ s: { phase: 'playing', you: 2 } });
    vi.setSystemTime(Date.now() + 60_000);
    const back = await w.call(`op=join&code=${code}&tab=${creator}`);
    expect(back.webSocket!.got[0]).toMatchObject({
      t: 'state',
      s: { phase: 'playing', you: 1, friend: 'here' },
    });
  });

  it('nobody joined: the code is gone after 10 min (as before)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const w = await load();
    const a = await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`);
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
      const r = await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`);
      expect(firstMsg(r)).toBe('state');
      codes.push(codeOf(r));
    }
    expect(firstMsg(await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`))).toBe(
      'slow-down',
    );
    expect(
      firstMsg(await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`, '198.51.100.9')),
    ).toBe('state');
    // a friend joins the first one: its place is free
    expect(firstMsg(await w.call(`op=join&code=${codes[0]}&tab=${tab()}`, '192.0.2.5'))).toBe(
      'state',
    );
    const fourth = await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`);
    expect(firstMsg(fourth)).toBe('state');
    expect(firstMsg(await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`))).toBe(
      'slow-down',
    );
    // the creator of the second one goes Back (leave): free again
    const { room, ctx } = w.rooms.get(codes[1])!;
    await room.webSocketMessage(ctx.sockets[0] as never, JSON.stringify({ v, t: 'leave' }));
    expect(firstMsg(await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`))).toBe(
      'state',
    );
    expect(firstMsg(await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`))).toBe(
      'slow-down',
    );
    // 10 min later the unjoined rooms have expired: all places free
    vi.setSystemTime(1_800_000_000_000 + ROOM_WAIT_MS + 1000);
    for (let k = 0; k < WAITING_ROOMS_PER_CLIENT; k++) {
      expect(firstMsg(await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`))).toBe(
        'state',
      );
    }
  });

  it('the creator coming back to its own waiting room does not free its place', async () => {
    const w = await load();
    const creators = Array.from({ length: WAITING_ROOMS_PER_CLIENT }, tab);
    const codes = [];
    for (const t of creators)
      codes.push(codeOf(await w.call(`op=create&public=0&size=6&set=classic&tab=${t}`)));
    const back = await w.call(`op=join&code=${codes[0]}&tab=${creators[0]}`);
    expect(back.webSocket!.got[0]).toMatchObject({ s: { phase: 'waiting', you: 1 } });
    expect(firstMsg(await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`))).toBe(
      'slow-down',
    );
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
      await expect(w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`)).rejects.toThrow();
    }
    w.env.ROOM.get = get;
    for (let k = 0; k < 3; k++) {
      expect(firstMsg(await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`))).toBe(
        'state',
      );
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
    const seat1 = w.rooms.get(code)!.room as unknown as { state: { tabs: string[] } };
    for (let k = 0; k < 30; k++) {
      const r = await w.call(`op=join&code=${code}&tab=${seat1.state.tabs[0]}`);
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
        w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`, ip),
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
              `https://rooms.test/ws?v=${v}&op=create&public=0&size=6&set=classic&tab=${tab()}`,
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
    const a = await w.call(`op=create&public=0&size=${size}&set=classic&tab=${tab()}`);
    const b = await w.call(`op=join&code=${codeOf(a)}&tab=${tab()}`);
    expect(firstMsg(b)).toBe('state');
    const { room, ctx } = w.rooms.get(codeOf(a))!;
    const [s1, s2] = ctx.sockets;
    const inner = room as unknown as Inner;
    const msg = (ws: FakeWs, m: object) =>
      room.webSocketMessage(ws as never, JSON.stringify({ v, ...m }));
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

  it('both again messages handled at the same time: exactly one new game reaches both players', async () => {
    const r = await room(6);
    await r.sweep(300);
    expect(r.inner.state.phase).toBe('ended');
    await Promise.all([r.msg(r.s1, { t: 'again' }), r.msg(r.s2, { t: 'again' })]);
    expect(r.inner.state.phase).toBe('playing');
    for (const ws of [r.s1, r.s2]) expect(evs(ws).filter((k) => k === 'new-game')).toHaveLength(1);
  });

  it("the app's fastest taps (one card per TAP_GAP_MS.card) win a 15-picture game in one streak and Play again still works", async () => {
    const r = await room(15);
    await r.sweep(TAP_GAP_MS.card);
    expect(r.inner.state.phase).toBe('ended');
    await Promise.all([r.msg(r.s1, { t: 'again' }), r.msg(r.s2, { t: 'again' })]);
    for (const ws of [r.s1, r.s2]) expect(evs(ws)).toContain('new-game');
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
  type Inner = { state: { set?: string; game: { cards: readonly string[] } | null } };
  const stateOf = (r: FakeResponse) =>
    r.webSocket!.got.find((m) => m.t === 'state') as unknown as { s: { set: string } };

  it('the creator picks the set: both seats get it in every state; the board is only its pictures', async () => {
    for (const set of PEXESO_SETS) {
      const w = await load();
      const a = await w.call(`op=create&public=0&size=10&set=${set}&tab=${tab()}`);
      expect(firstMsg(a)).toBe('state');
      expect(stateOf(a).s.set).toBe(set);
      const b = await w.call(`op=join&code=${codeOf(a)}&tab=${tab()}`);
      expect(firstMsg(b)).toBe('state');
      const { room, ctx } = w.rooms.get(codeOf(a))!;
      const inner = room as unknown as Inner;
      expect(inner.state.set).toBe(set);
      const cards = inner.state.game!.cards;
      expect(cards).toHaveLength(20);
      for (const p of cards) expect(SET_PICTURES[set]).toContain(p);
      // what each seat's socket received since: every state carries the set
      for (const ws of ctx.sockets) {
        const states = ws.sent.map((m) => JSON.parse(m)).filter((m) => m.t === 'state');
        expect(states.length).toBeGreaterThan(0);
        for (const m of states) expect(m.s.set).toBe(set);
      }
      // stored with the room
      expect((ctx.storage.data.get('s') as { set: string }).set).toBe(set);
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
      const r = await w.call(`op=create&public=0&size=6${bad}&tab=${tab()}`);
      expect(firstMsg(r), bad).toBe('bad');
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.bad);
    }
    expect(w.roomCalls()).toBe(0);
    // none of them took a waiting place or a create of this minute
    for (let k = 0; k < WAITING_ROOMS_PER_CLIENT; k++)
      expect(firstMsg(await w.call(`op=create&public=0&size=6&set=classic&tab=${tab()}`))).toBe(
        'state',
      );
  });

  it('an app of protocol 2 gets the version answer ("update"), for create and join', async () => {
    const w = await load();
    for (const query of [
      `op=create&public=0&size=6&tab=${tab()}`,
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

  // SCRUM-386 review: checks what the title says (both seats); Play again of such a room is in
  // room.test.ts (pure deal).
  it('a room stored before the deploy (no set) is Classic for both seats when they come back', async () => {
    const w = await load();
    const creator = tab();
    const joiner = tab();
    const a = await w.call(`op=create&public=0&size=6&set=${PEXESO_SETS[1]}&tab=${creator}`);
    const code = codeOf(a);
    const b = await w.call(`op=join&code=${code}&tab=${joiner}`);
    expect(firstMsg(b)).toBe('state');
    // The stored room as protocol 2 wrote it (no set), loaded by a fresh object after a deploy.
    const stored = structuredClone(w.rooms.get(code)!.ctx.storage.data.get('s')) as Record<
      string,
      unknown
    >;
    delete stored.set;
    stored.game = {
      ...(stored.game as object),
      cards: SET_PICTURES.classic.slice(0, 6).flatMap((p) => [p, p]),
    };
    const ctx = w.rooms.get(code)!.ctx;
    ctx.storage.data.set('s', stored);
    ctx.sockets.length = 0;
    const room = new w.mod.Room(ctx as never, w.env as never);
    w.rooms.set(code, { ctx, room });
    await ctx.ready;
    const back = await w.call(`op=join&code=${code}&tab=${creator}`);
    expect(stateOf(back).s).toMatchObject({ you: 1, set: 'classic' });
    const backB = await w.call(`op=join&code=${code}&tab=${joiner}`);
    expect(stateOf(backB).s).toMatchObject({ you: 2, set: 'classic' });
  });
});
