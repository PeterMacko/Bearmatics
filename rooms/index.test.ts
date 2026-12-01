// SCRUM-371 (code review of SCRUM-368): the rooms Worker and the Room/Guard Durable Objects
// with fake Cloudflare parts (sockets, storage, namespaces), in Node. Covers the wrong-join
// limiter race (S1), no storage writes for no-op messages + the per-socket message limit (S2),
// the create limit and fast expiry of abandoned waiting rooms (S3), and the stripped internal
// header (S8).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSE, ROOMS_PROTOCOL_VERSION, ROOM_WAIT_MS } from '../shared/roomsProtocol';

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
    const created = await w.call(`op=create&size=6&tab=${tab()}`);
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
    const created = await w.call(`op=create&size=6&tab=${tab()}`);
    expect(created.status).toBe(101);
    expect(created.headers.get('x-room-result')).toBeNull();
    const wrong = await w.call(`op=join&code=0001&tab=${tab()}`);
    expect(firstMsg(wrong)).toBe('no-game');
    expect(wrong.headers.get('x-room-result')).toBeNull();
  });
});

describe('S3: room creation is limited', () => {
  it('more than 10 creates a minute from one client get slow-down; others are not affected', async () => {
    const w = await load();
    const res = [];
    for (let k = 0; k < 12; k++) res.push(await w.call(`op=create&size=6&tab=${tab()}`));
    expect(res.slice(0, 10).map(firstMsg)).toEqual(Array(10).fill('state'));
    expect(res.slice(10).map(firstMsg)).toEqual(['slow-down', 'slow-down']);
    const other = await w.call(`op=create&size=6&tab=${tab()}`, '198.51.100.9');
    expect(firstMsg(other)).toBe('state');
  });

  it('parallel creates cannot get past the limit either', async () => {
    const w = await load();
    const res = await Promise.all(
      Array.from({ length: 30 }, () => w.call(`op=create&size=6&tab=${tab()}`)),
    );
    expect(res.map(firstMsg).filter((t) => t === 'state')).toHaveLength(10);
  });

  it('tries at most 8 codes when codes are taken', async () => {
    const w = await load();
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.4242);
    const cryptoSpy = vi
      .spyOn(crypto, 'getRandomValues')
      .mockImplementation(((a: Uint32Array) => a.fill(Math.floor(0.42425 * 2 ** 32))) as never); // always code 4242
    expect(firstMsg(await w.call(`op=create&size=6&tab=${tab()}`))).toBe('state');
    const before = w.roomCalls();
    const second = await w.call(`op=create&size=6&tab=${tab()}`);
    expect(firstMsg(second)).toBe('bad');
    expect(w.roomCalls() - before).toBeLessThanOrEqual(8);
    spy.mockRestore();
    cryptoSpy.mockRestore();
  });
});

/** A room with both seats connected; returns the server-side sockets. */
async function startedRoom() {
  const w = await load();
  const a = await w.call(`op=create&size=6&tab=${tab()}`);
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

describe('S3: an abandoned waiting room is deleted soon', () => {
  it('60 s after the creator went away without a joiner, the code is gone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const w = await load();
    const a = await w.call(`op=create&size=6&tab=${tab()}`);
    const code = (a.webSocket!.got[0] as unknown as { s: { code: string } }).s.code;
    const { room, ctx } = w.rooms.get(code)!;
    const [s1] = ctx.sockets;
    s1.readyState = 3;
    await room.webSocketClose(s1 as never, 1006);
    expect(ctx.storage.alarm).toBe(Date.now() + 60_000);
    vi.setSystemTime(Date.now() + 60_000);
    const late = await w.call(`op=join&code=${code}&tab=${tab()}`);
    expect(firstMsg(late)).toBe('expired');
    expect(ROOM_WAIT_MS).toBe(10 * 60_000);
  });
});
