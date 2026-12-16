// SCRUM-371 / SCRUM-429: fake Cloudflare parts (sockets, storage, namespaces) for the rooms
// Worker tests in Node. Each test file still calls `vi.mock('cloudflare:workers', ...)` itself
// (hoisted per file) and `installFakeRuntime()` once. Stubs await a tick per call, so parallel
// requests really interleave like on Cloudflare.
import { afterEach, beforeEach, vi } from 'vitest';
import { ROOMS_PROTOCOL_VERSION } from '../shared/roomsProtocol';

const v = ROOMS_PROTOCOL_VERSION;

export class FakeWs {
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

export class FakeResponse {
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

/** Install the fake WebSocketPair/Response before each test; restore after. */
export function installFakeRuntime() {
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
}

export class FakeStorage {
  data = new Map<string, unknown>();
  /** Every write: put, delete, setAlarm, deleteAlarm. */
  writes = 0;
  alarm: number | null = null;
  async get<T>(k: string) {
    return this.data.get(k) as T | undefined;
  }
  async put(k: string, val: unknown) {
    this.writes++;
    this.data.set(k, structuredClone(val));
  }
  async delete(k: string) {
    this.writes++;
    return this.data.delete(k);
  }
  async getAlarm() {
    return this.alarm;
  }
  async setAlarm(t: number) {
    this.writes++;
    this.alarm = t;
  }
  async deleteAlarm() {
    this.writes++;
    this.alarm = null;
  }
  async deleteAll() {
    this.data.clear();
  }
}

export class FakeCtx {
  storage = new FakeStorage();
  sockets: FakeWs[] = [];
  setWebSocketAutoResponse() {}
  ready: Promise<void> = Promise.resolve();
  /** Like Cloudflare: no event reaches the object before this finished. */
  blockConcurrencyWhile(fn: () => Promise<void>) {
    this.ready = fn();
    return this.ready;
  }
  acceptWebSocket(ws: FakeWs, tags: string[] = []) {
    ws.tags = tags;
    this.sockets.push(ws);
  }
  getWebSockets(tag?: string) {
    return this.sockets.filter((w) => !tag || w.tags.includes(tag));
  }
}

export const tick = () => new Promise((r) => setTimeout(r, 1));

/** An RPC-style stub: every call is async and takes a moment, like a real one. */
function rpc(target: (name: string) => Promise<object>, onCall?: (name: string) => void) {
  return new Proxy(
    {},
    {
      get:
        (_t, name: string) =>
        async (...args: unknown[]) => {
          onCall?.(name);
          await tick();
          const obj = (await target(name)) as Record<string, (...a: unknown[]) => unknown>;
          return obj[name](...args);
        },
    },
  );
}

export async function load() {
  const mod = await import('./index');
  const rooms = new Map<string, { room: InstanceType<typeof mod.Room>; ctx: FakeCtx }>();
  let roomCalls = 0;
  /** QA L3: `check` calls to Rooms (Lobby -> Room), by code. */
  const roomChecks: string[] = [];
  /** Rooms restarted and not woken yet (Cloudflare builds a Durable Object on its next event). */
  const evicted = new Set<string>();
  const roomOf = async (id: string) => {
    let r = rooms.get(id);
    if (!r) {
      const ctx = new FakeCtx();
      r = { ctx, room: new mod.Room(ctx as never, env as never) };
      rooms.set(id, r);
    } else if (evicted.delete(id)) r.room = new mod.Room(r.ctx as never, env as never);
    await r.ctx.ready;
    return r;
  };
  const lobbyCalls: string[] = [];
  const env = {
    ROOMS_ENV: 'preview' as 'preview' | 'live',
    ROOM: {
      idFromName: (n: string) => n,
      get: (id: string) => ({
        fetch: async (req: Request) => {
          roomCalls++;
          await tick(); // a Durable Object call takes a moment
          return (await roomOf(id)).room.fetch(req);
        },
        check: async () => {
          roomChecks.push(id);
          await tick();
          return (await roomOf(id)).room.check();
        },
      }),
    },
    GUARD: undefined as unknown,
    LOBBY: undefined as unknown,
  };
  const guardCtx = new FakeCtx();
  const guard = { obj: new mod.Guard(guardCtx as never, env as never) };
  env.GUARD = {
    idFromName: (n: string) => n,
    get: () => rpc(async () => guard.obj),
  };
  /** Restart the Guard (deploy/eviction): its memory (counters, places) is gone, the salt stays. */
  const restartGuard = () => {
    guard.obj = new mod.Guard(guardCtx as never, env as never);
  };
  const lobbyCtx = new FakeCtx();
  const lobby = { ctx: lobbyCtx, obj: new mod.Lobby(lobbyCtx as never, env as never) };
  /**
   * Lobby faults. `fail(name)` true = that call throws, and (like Cloudflare) the stub it went
   * through is broken for good: every later call through it throws until a new `get()`.
   * `gate` (for calls where `gated(name)`) holds calls in flight, in the order they were made.
   */
  const lobbyFault = {
    fail: null as ((name: string) => boolean) | null,
    gets: 0,
    brokenCalls: 0,
    gate: null as Promise<void> | null,
    gated: (_name: string) => true,
  };
  env.LOBBY = {
    idFromName: (n: string) => n,
    get: () => {
      lobbyFault.gets++;
      let broken = false;
      return rpc(
        async (name) => {
          if (lobbyFault.gate && lobbyFault.gated(name)) await lobbyFault.gate;
          if (broken || lobbyFault.fail?.(name)) {
            broken = true;
            lobbyFault.brokenCalls++;
            throw new Error('Durable Object stub disconnected');
          }
          await lobby.ctx.ready;
          return lobby.obj;
        },
        (name) => lobbyCalls.push(name),
      );
    },
  };
  /**
   * Restart the Lobby object: memory gone, storage kept. Hub sockets are kept (a wake-up from
   * hibernation) unless `dropSockets` (a deploy/restart closes them).
   */
  const restartLobby = async (dropSockets = false) => {
    if (dropSockets) {
      for (const ws of lobbyCtx.sockets) ws.readyState = 3;
      lobbyCtx.sockets = [];
    }
    lobby.obj = new mod.Lobby(lobbyCtx as never, env as never);
    await lobbyCtx.ready;
  };
  /**
   * Restart the Room `code` (deploy/eviction): memory gone, storage kept. A deploy also drops
   * every socket (`keepSockets` = a plain hibernation wake-up keeps them).
   */
  const restartRoom = async (code: string, keepSockets = false) => {
    const r = rooms.get(code)!;
    if (!keepSockets) {
      for (const ws of r.ctx.sockets) ws.readyState = 3;
      r.ctx.sockets = [];
    }
    r.room = new mod.Room(r.ctx as never, env as never);
    await r.ctx.ready;
    return r;
  };
  /**
   * QA L3: a deploy/restart of the Room `code` (sockets gone, storage kept) that nothing wakes:
   * the object is built again only on its next call (fetch, check), like on Cloudflare.
   */
  const evictRoom = (code: string) => {
    const r = rooms.get(code)!;
    for (const ws of r.ctx.sockets) ws.readyState = 3;
    r.ctx.sockets = [];
    evicted.add(code);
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
  /** Open a hub's lobby socket (`/lobby?<query>`). */
  const hub = (
    query = `v=${v}`,
    ip = '203.0.113.7',
    headers: Record<string, string> = { Upgrade: 'websocket', Origin: 'http://localhost:5173' },
  ) =>
    mod.default.fetch(
      new Request(`https://rooms.test/lobby?${query}`, {
        headers: { ...headers, 'CF-Connecting-IP': ip },
      }),
      env as never,
    ) as unknown as Promise<FakeResponse>;
  return {
    mod,
    env,
    rooms,
    lobby,
    lobbyCalls,
    lobbyFault,
    restartLobby,
    restartGuard,
    guard,
    guardCtx,
    restartRoom,
    evictRoom,
    roomChecks,
    call,
    hub,
    roomCalls: () => roomCalls,
  };
}

let n = 0;
export const tab = () => `tab${String(++n).padStart(13, '0')}`;
export const firstMsg = (r: FakeResponse) => r.webSocket!.got[0]?.t;
/** The code of a create answer. */
export const codeOf = (r: FakeResponse) =>
  (r.webSocket!.got[0] as unknown as { s: { code: string } }).s.code;
