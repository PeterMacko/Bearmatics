// SCRUM-429: the public games list (Lobby Durable Object), the public limits and listed joins,
// with the fake Cloudflare runtime (rooms/testRuntime.ts) in Node.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSE,
  LOBBY_MAX_SHOWN,
  PUBLIC_WAITING_PER_CLIENT,
  PUBLIC_WAITING_TOTAL,
  ROOM_WAIT_MS,
  ROOMS_PROTOCOL_VERSION,
  WRONG_JOINS_PER_MINUTE,
} from '../shared/roomsProtocol';
import {
  LOBBY_PURGE_MS,
  LOBBY_SEEN_MS,
  LOBBY_SOCKETS_PER_CLIENT,
  LOBBY_SOCKETS_TOTAL,
  type LobbyEntry,
} from './lobby';
import {
  codeOf,
  FakeWs,
  firstMsg,
  installFakeRuntime,
  load,
  tab,
  tick,
  type FakeResponse,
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

type W = Awaited<ReturnType<typeof load>>;
const T0 = 1_800_000_000_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

const create = (w: W, pub: boolean, ip?: string, t = tab(), size = 6, set = 'classic') =>
  w.call(`op=create&size=${size}&set=${set}&public=${pub ? 1 : 0}&tab=${t}`, ip);

/** Raw lobby messages a hub received. */
const raw = (hub: FakeResponse) => hub.webSocket!.peer!.sent;
/** The games of the last list a hub received. */
const games = (hub: FakeResponse) =>
  (JSON.parse(raw(hub).at(-1)!) as { games: { code: string }[] }).games;
const codes = (hub: FakeResponse) => games(hub).map((g) => g.code);

/** The creator's server-side socket of the room `code`. */
const creatorWs = (w: W, code: string) => w.rooms.get(code)!.ctx.sockets[0];
async function disconnectCreator(w: W, code: string) {
  const { room } = w.rooms.get(code)!;
  const ws = creatorWs(w, code);
  ws.readyState = 3;
  await room.webSocketClose(ws as never, 1006);
}
/** Cloudflare drops a fired alarm, then runs the handler. */
async function fireLobbyAlarm(w: W) {
  w.lobby.ctx.storage.alarm = null;
  await w.lobby.obj.alarm();
}
const stored = (w: W) => (w.lobby.ctx.storage.data.get('g') ?? []) as LobbyEntry[];

describe('AC8: the lobby message carries only code, size, set and order', () => {
  it('exact JSON on connect and on a change', async () => {
    const w = await load();
    const hub = await w.hub();
    expect(hub.status).toBe(101);
    expect(raw(hub)).toEqual([`{"v":${v},"t":"lobby","games":[]}`]);
    const a = await create(w, true, undefined, tab(), 10, 'pokemon');
    const code = codeOf(a);
    expect(raw(hub)).toEqual([
      `{"v":${v},"t":"lobby","games":[]}`,
      `{"v":${v},"t":"lobby","games":[{"code":"${code}","size":10,"set":"pokemon"}]}`,
    ]);
    // a hub that connects later gets the same list at once
    const late = await w.hub();
    expect(raw(late)).toEqual([raw(hub)[1]]);
  });

  it('stores per public room only code, size, set, created time and listed; nothing about clients', async () => {
    const w = await load();
    const a = await create(w, true, '198.51.100.20');
    expect(Object.keys(stored(w)[0]).sort()).toEqual(
      ['code', 'created', 'listed', 'set', 'size'].sort(),
    );
    expect(stored(w)[0]).toEqual({
      code: codeOf(a),
      size: 6,
      set: 'classic',
      created: T0,
      listed: true,
    });
    expect([...w.lobby.ctx.storage.data.keys()]).toEqual(['g']);
    const text = JSON.stringify([...w.lobby.ctx.storage.data.values()]);
    expect(text).not.toMatch(/198\.51|tab0|ip|addr/i);
  });
});

describe('AC2/AC4: listing rules', () => {
  it('a private game is never listed and never calls the Lobby', async () => {
    const w = await load();
    const hub = await w.hub();
    const a = await create(w, false);
    await disconnectCreator(w, codeOf(a));
    await w.call(`op=join&code=${codeOf(a)}&tab=${tab()}`, '192.0.2.5');
    expect(raw(hub)).toHaveLength(1);
    expect(w.lobbyCalls.filter((c) => c !== 'fetch')).toEqual([]);
    expect(w.lobby.ctx.storage.writes).toBe(0);
  });

  it('listed while waiting + creator connected; unlisted on disconnect, relisted on reconnect, removed on join', async () => {
    const w = await load();
    const hub = await w.hub();
    const creator = tab();
    const code = codeOf(await create(w, true, undefined, creator));
    expect(codes(hub)).toEqual([code]);
    await disconnectCreator(w, code);
    expect(codes(hub)).toEqual([]);
    expect(stored(w)).toMatchObject([{ code, listed: false }]); // still waiting: counts in the total
    vi.setSystemTime(T0 + 5 * 60_000);
    const back = await w.call(`op=join&code=${code}&tab=${creator}`);
    expect(back.webSocket!.got[0]).toMatchObject({ t: 'state', s: { you: 1, phase: 'waiting' } });
    expect(codes(hub)).toEqual([code]);
    const friend = await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.5');
    expect(firstMsg(friend)).toBe('state');
    expect(codes(hub)).toEqual([]);
    expect(stored(w)).toEqual([]);
    expect(raw(hub)).toHaveLength(5); // [] , [code], [], [code], []
  });

  it('removed when the creator leaves (Back) and when the room expires after the wait', async () => {
    const w = await load();
    const hub = await w.hub();
    const a = codeOf(await create(w, true));
    const b = codeOf(await create(w, true));
    expect([...codes(hub)].sort()).toEqual([a, b].sort());
    const { room, ctx } = w.rooms.get(a)!;
    await room.webSocketMessage(ctx.sockets[0] as never, JSON.stringify({ v, t: 'leave' }));
    expect(codes(hub)).toEqual([b]);
    // b's alarm at the end of the wait deletes it
    vi.setSystemTime(T0 + ROOM_WAIT_MS);
    await w.rooms.get(b)!.room.alarm();
    expect(codes(hub)).toEqual([]);
    expect(stored(w)).toEqual([]);
  });

  it('an expired room found by a join is removed too', async () => {
    const w = await load();
    const hub = await w.hub();
    const code = codeOf(await create(w, true));
    vi.setSystemTime(T0 + ROOM_WAIT_MS + 1);
    expect(firstMsg(await w.call(`op=join&code=${code}&tab=${tab()}`))).toBe('expired');
    expect(codes(hub)).toEqual([]);
  });

  it('the Lobby alarm purges a row whose notification was lost (no ghost rows)', async () => {
    const w = await load();
    const hub = await w.hub();
    // the Room's remove never arrives: report a room directly
    await w.lobby.obj.update('4321', 6, 'classic', T0, true);
    expect(codes(hub)).toEqual(['4321']);
    expect(w.lobby.ctx.storage.alarm).toBe(T0 + LOBBY_PURGE_MS);
    vi.setSystemTime(T0 + LOBBY_PURGE_MS - 1);
    await fireLobbyAlarm(w);
    expect(codes(hub)).toEqual(['4321']);
    vi.setSystemTime(T0 + LOBBY_PURGE_MS);
    await fireLobbyAlarm(w);
    expect(codes(hub)).toEqual([]);
    expect(stored(w)).toEqual([]);
    expect(w.lobby.ctx.storage.alarm).toBeNull();
  });

  it('longest waiting first, at most 12 shown; the 13th shows when one goes', async () => {
    const w = await load();
    const hub = await w.hub();
    const made: string[] = [];
    for (let k = 0; k < 15; k++) {
      vi.setSystemTime(T0 + k * 1000);
      made.push(codeOf(await create(w, true, `198.51.100.${Math.floor(k / 3)}`)));
    }
    expect(games(hub)).toHaveLength(LOBBY_MAX_SHOWN);
    expect(codes(hub)).toEqual(made.slice(0, 12));
    // the 14th disconnects: nothing visible changes, nothing is sent
    const before = raw(hub).length;
    await disconnectCreator(w, made[13]);
    expect(raw(hub)).toHaveLength(before);
    // the oldest is joined: the 13th moves in (the 14th is unlisted)
    await w.call(`op=join&code=${made[0]}&tab=${tab()}`, '192.0.2.5');
    expect(codes(hub)).toEqual(made.slice(1, 13));
    await disconnectCreator(w, made[1]);
    expect(codes(hub)).toEqual([...made.slice(2, 13), made[14]]);
  });

  it('nothing changed = no storage write, no alarm reset, no send', async () => {
    const w = await load();
    const hub = await w.hub();
    await w.lobby.obj.update('1111', 6, 'classic', T0, true);
    const writes = w.lobby.ctx.storage.writes;
    const sent = raw(hub).length;
    await w.lobby.obj.update('1111', 6, 'classic', T0, true);
    await w.lobby.obj.remove('2222');
    await fireLobbyAlarm(w); // nothing due: same alarm, no write
    expect(w.lobby.ctx.storage.writes).toBe(writes + 1); // only the re-set alarm after it fired
    await w.lobby.obj.update('1111', 6, 'classic', T0, true);
    expect(w.lobby.ctx.storage.writes).toBe(writes + 1);
    expect(raw(hub)).toHaveLength(sent);
    // a second game created later does not move the alarm
    await w.lobby.obj.update('3333', 6, 'classic', T0 + 1000, true);
    expect(w.lobby.ctx.storage.alarm).toBe(T0 + LOBBY_PURGE_MS);
  });

  it('a restarted Lobby keeps its rows (storage) and sends no duplicate list', async () => {
    const w = await load();
    const hub = await w.hub();
    const code = codeOf(await create(w, true));
    await w.restartLobby();
    const sent = raw(hub).length;
    await w.lobby.obj.update(code, 6, 'classic', T0, true);
    expect(raw(hub)).toHaveLength(sent);
    const late = await w.hub();
    expect(codes(late)).toEqual([code]);
  });

  it('a private room whose creator comes back lists nothing', async () => {
    const w = await load();
    const creator = tab();
    const code = codeOf(await create(w, false, undefined, creator));
    await disconnectCreator(w, code);
    await w.call(`op=join&code=${code}&tab=${creator}`);
    expect(stored(w)).toEqual([]);
  });
});

describe('AC7: public limits (3 per client, 30 in total)', () => {
  it('the 4th public waiting game of one client gets slow-down; private still works; others not affected', async () => {
    const w = await load();
    const made = [];
    for (let k = 0; k < PUBLIC_WAITING_PER_CLIENT; k++) {
      const r = await create(w, true);
      expect(firstMsg(r)).toBe('state');
      made.push(codeOf(r));
    }
    const fourth = await create(w, true);
    expect(firstMsg(fourth)).toBe('slow-down');
    expect(fourth.webSocket!.peer!.closedWith).toBe(CLOSE.slowDown);
    expect(firstMsg(await create(w, false))).toBe('state');
    expect(firstMsg(await create(w, true, '198.51.100.9'))).toBe('state');
    // joined: its public place is free
    await w.call(`op=join&code=${made[0]}&tab=${tab()}`, '192.0.2.5');
    expect(firstMsg(await create(w, true))).toBe('state');
    expect(firstMsg(await create(w, true))).toBe('slow-down');
    // left (Back): free
    const { room, ctx } = w.rooms.get(made[1])!;
    await room.webSocketMessage(ctx.sockets[0] as never, JSON.stringify({ v, t: 'leave' }));
    expect(firstMsg(await create(w, true))).toBe('state');
    // expired after the wait: all free
    vi.setSystemTime(T0 + ROOM_WAIT_MS + 1000);
    for (let k = 0; k < PUBLIC_WAITING_PER_CLIENT; k++)
      expect(firstMsg(await create(w, true))).toBe('state');
  });

  it('a disconnected creator still holds its public place (waiting, unlisted)', async () => {
    const w = await load();
    for (let k = 0; k < PUBLIC_WAITING_PER_CLIENT; k++) {
      await disconnectCreator(w, codeOf(await create(w, true)));
    }
    expect(firstMsg(await create(w, true))).toBe('slow-down');
  });

  it('the 31st public waiting game overall gets slow-down (unlisted ones count too)', async () => {
    const w = await load();
    const made = [];
    for (let k = 0; k < PUBLIC_WAITING_TOTAL; k++) {
      const r = await create(w, true, `198.51.100.${Math.floor(k / 3)}`);
      expect(firstMsg(r)).toBe('state');
      made.push(codeOf(r));
    }
    await disconnectCreator(w, made[0]);
    expect(firstMsg(await create(w, true, '192.0.2.77'))).toBe('slow-down');
    expect(firstMsg(await create(w, false, '192.0.2.77'))).toBe('state');
    await w.call(`op=join&code=${made[5]}&tab=${tab()}`, '192.0.2.5');
    expect(firstMsg(await create(w, true, '192.0.2.77'))).toBe('state');
    expect(firstMsg(await create(w, true, '192.0.2.78'))).toBe('slow-down');
  });

  it('parallel public creates cannot get past either cap', async () => {
    const w = await load();
    const one = await Promise.all(Array.from({ length: 10 }, () => create(w, true, '192.0.2.1')));
    expect(one.map(firstMsg).filter((t) => t === 'state')).toHaveLength(PUBLIC_WAITING_PER_CLIENT);
    const many = await Promise.all(
      Array.from({ length: 60 }, (_, k) => create(w, true, `198.51.100.${k % 20}`)),
    );
    expect(many.map(firstMsg).filter((t) => t === 'state')).toHaveLength(
      PUBLIC_WAITING_TOTAL - PUBLIC_WAITING_PER_CLIENT,
    );
    expect(stored(w)).toHaveLength(PUBLIC_WAITING_TOTAL);
  });

  it('a public create that failed holds no place (refund in Guard and Lobby)', async () => {
    const w = await load();
    const get = w.env.ROOM.get;
    w.env.ROOM.get = () => ({
      fetch: async () => {
        await tick();
        throw new Error('Durable Object reset');
      },
    });
    for (let k = 0; k < 40; k++) {
      await expect(create(w, true, `198.51.100.${k % 2}`)).rejects.toThrow();
    }
    w.env.ROOM.get = get;
    for (let k = 0; k < PUBLIC_WAITING_PER_CLIENT; k++)
      expect(firstMsg(await create(w, true, '198.51.100.0'))).toBe('state');
    for (let k = 0; k < PUBLIC_WAITING_TOTAL - PUBLIC_WAITING_PER_CLIENT; k++)
      expect(firstMsg(await create(w, true, `192.0.2.${Math.floor(k / 3)}`))).toBe('state');
    expect(firstMsg(await create(w, true, '192.0.2.200'))).toBe('slow-down');
  });

  it('a refused public create (total full) does not use a waiting place or a create of the minute', async () => {
    const w = await load();
    for (let k = 0; k < PUBLIC_WAITING_TOTAL; k++)
      await create(w, true, `198.51.100.${Math.floor(k / 3)}`);
    for (let k = 0; k < 40; k++) expect(firstMsg(await create(w, true))).toBe('slow-down');
    // this client still has all 10 waiting places
    for (let k = 0; k < 10; k++) expect(firstMsg(await create(w, false))).toBe('state');
  });

  it('local no-limits switch lifts the per-client cap only; the 30 in total stays', async () => {
    const w = await load();
    (w.env as Record<string, unknown>).ROOMS_LOCAL_NO_LIMITS = '1';
    const res = await Promise.all(
      Array.from({ length: PUBLIC_WAITING_TOTAL + 5 }, () => create(w, true, '127.0.0.1')),
    );
    expect(res.map(firstMsg).filter((t) => t === 'state')).toHaveLength(PUBLIC_WAITING_TOTAL);
    expect(res.map(firstMsg).filter((t) => t === 'slow-down')).toHaveLength(5);
  });
});

describe('AC7: a listed code never counts as a wrong join', () => {
  it('from=list on a code listed within 2 min that is gone: no-game, refunded', async () => {
    const w = await load();
    const code = codeOf(await create(w, true, '198.51.100.1'));
    const { room, ctx } = w.rooms.get(code)!;
    await room.webSocketMessage(ctx.sockets[0] as never, JSON.stringify({ v, t: 'leave' }));
    for (let k = 0; k < 30; k++) {
      const r = await w.call(`op=join&code=${code}&tab=${tab()}&from=list`);
      expect(firstMsg(r)).toBe('no-game');
    }
    // the whole budget of wrong codes is still there
    for (let k = 0; k < WRONG_JOINS_PER_MINUTE; k++)
      expect(firstMsg(await w.call(`op=join&code=${String(7000 + k)}&tab=${tab()}`))).toBe(
        'no-game',
      );
    expect(firstMsg(await w.call(`op=join&code=7999&tab=${tab()}`))).toBe('slow-down');
  });

  it('from=list on a code never listed counts as wrong (no bypass); a listing older than 2 min too', async () => {
    const w = await load();
    const res = [];
    for (let k = 0; k < 25; k++)
      res.push(firstMsg(await w.call(`op=join&code=${String(6000 + k)}&tab=${tab()}&from=list`)));
    expect(res.filter((t) => t === 'no-game')).toHaveLength(WRONG_JOINS_PER_MINUTE);
    expect(res.filter((t) => t === 'slow-down')).toHaveLength(5);
    // an old listing
    const w2 = await load();
    const code = codeOf(await create(w2, true, '198.51.100.1'));
    await w2.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.5'); // joined: removed
    vi.setSystemTime(T0 + LOBBY_SEEN_MS);
    // the game is still running, so build a fresh no-game code: delete the room
    w2.rooms.delete(code);
    const r2 = [];
    for (let k = 0; k < 25; k++)
      r2.push(firstMsg(await w2.call(`op=join&code=${code}&tab=${tab()}&from=list`)));
    expect(r2.filter((t) => t === 'slow-down')).toHaveLength(5);
  });

  it('a private game code sent with from=list is not refunded (it was never listed)', async () => {
    const w = await load();
    const code = codeOf(await create(w, false, '198.51.100.1'));
    const { room, ctx } = w.rooms.get(code)!;
    await room.webSocketMessage(ctx.sockets[0] as never, JSON.stringify({ v, t: 'leave' }));
    const res = [];
    for (let k = 0; k < 25; k++)
      res.push(firstMsg(await w.call(`op=join&code=${code}&tab=${tab()}&from=list`)));
    expect(res.filter((t) => t === 'slow-down')).toHaveLength(5);
  });

  it('a listed join that finds the room full is refunded as before; one that wins gets the seat', async () => {
    const w = await load();
    const code = codeOf(await create(w, true, '198.51.100.1'));
    const [a, b] = await Promise.all([
      w.call(`op=join&code=${code}&tab=${tab()}&from=list`, '192.0.2.5'),
      w.call(`op=join&code=${code}&tab=${tab()}&from=list`, '192.0.2.6'),
    ]);
    expect([firstMsg(a), firstMsg(b)].sort()).toEqual(['full', 'state']);
  });
});

describe('lobby socket: origin, version, bad, caps, messages', () => {
  it('origin rules as /ws: live = live host only; preview = previews + localhost', async () => {
    const w = await load();
    const up = (origin?: string) => ({
      Upgrade: 'websocket',
      ...(origin ? { Origin: origin } : {}),
    });
    expect((await w.hub(`v=${v}`, undefined, up())).status).toBe(403);
    expect((await w.hub(`v=${v}`, undefined, up('https://evil.example'))).status).toBe(403);
    expect(
      (await w.hub(`v=${v}`, undefined, up('https://feat-x-bearmatics.pro22.workers.dev'))).status,
    ).toBe(101);
    expect((await w.hub(`v=${v}`, undefined, { Origin: 'http://localhost:5173' })).status).toBe(
      426,
    );
    w.env.ROOMS_ENV = 'live';
    expect((await w.hub(`v=${v}`, undefined, up('http://localhost:5173'))).status).toBe(403);
    expect(
      (await w.hub(`v=${v}`, undefined, up('https://feat-x-bearmatics.pro22.workers.dev'))).status,
    ).toBe(403);
    expect(
      (await w.hub(`v=${v}`, undefined, up('https://bearmatics.pro22.workers.dev'))).status,
    ).toBe(101);
  });

  it('a protocol 3 app gets version on /lobby and /ws; a bad query gets bad; no Lobby touched', async () => {
    const w = await load();
    for (const q of ['v=3', '', 'v=5']) {
      const r = await w.hub(q);
      expect(r.webSocket!.got).toEqual([{ v, t: 'version' }]);
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.version);
    }
    for (const q of [`v=${v}&x=1`, `v=${v}&v=${v}`]) {
      const r = await w.hub(q);
      expect(firstMsg(r)).toBe('bad');
      expect(r.webSocket!.peer!.closedWith).toBe(CLOSE.bad);
    }
    for (const query of [
      `op=create&size=6&set=classic&tab=${tab()}`,
      `op=join&code=1234&tab=${tab()}`,
    ]) {
      const r = (await w.mod.default.fetch(
        new Request(`https://rooms.test/ws?v=3&${query}`, {
          headers: { Upgrade: 'websocket', Origin: 'http://localhost:5173' },
        }),
        w.env as never,
      )) as unknown as FakeResponse;
      expect(firstMsg(r)).toBe('version');
    }
    expect(w.lobbyCalls).toEqual([]);
    expect(w.roomCalls()).toBe(0);
  });

  it('a public create without a valid public=0|1 is bad before any room is touched', async () => {
    const w = await load();
    for (const bad of ['', '&public=yes', '&public=1&public=1']) {
      const r = await w.call(`op=create&size=6&set=classic${bad}&tab=${tab()}`);
      expect(firstMsg(r), bad).toBe('bad');
    }
    expect(w.roomCalls()).toBe(0);
  });

  it('the hub socket is accepted with hibernation, tagged by a hash (never the address)', async () => {
    const w = await load();
    await w.hub(`v=${v}`, '198.51.100.44');
    const [ws] = w.lobby.ctx.sockets;
    expect(ws.tags).toHaveLength(1);
    expect(ws.tags[0]).toMatch(/^c:[0-9a-f]{32}$/);
    expect(ws.tags[0]).not.toContain('198');
  });

  it('any message besides the auto-answered hb closes the socket as bad', async () => {
    const w = await load();
    const hub = await w.hub();
    const [ws] = w.lobby.ctx.sockets;
    await w.lobby.obj.webSocketMessage(ws as never);
    expect(ws.closedWith).toBe(CLOSE.bad);
    expect(hub.webSocket!.got.at(-1)).toEqual({ v, t: 'bad' });
  });

  it('the 11th socket of one client and the 2,001st in total get slow-down', async () => {
    const w = await load();
    for (let k = 0; k < LOBBY_SOCKETS_PER_CLIENT; k++)
      expect((await w.hub()).webSocket!.got[0].t).toBe('lobby');
    const over = await w.hub();
    expect(firstMsg(over)).toBe('slow-down');
    expect(over.webSocket!.peer!.closedWith).toBe(CLOSE.slowDown);
    expect(firstMsg(await w.hub(`v=${v}`, '198.51.100.3'))).toBe('lobby');
    // a closed socket frees its place
    w.lobby.ctx.sockets[0].readyState = 3;
    expect(firstMsg(await w.hub())).toBe('lobby');
    // total
    while (w.lobby.ctx.sockets.filter((s) => s.readyState === 1).length < LOBBY_SOCKETS_TOTAL) {
      const s = new FakeWs();
      s.tags = ['c:other'];
      w.lobby.ctx.sockets.push(s);
    }
    expect(firstMsg(await w.hub(`v=${v}`, '198.51.100.99'))).toBe('slow-down');
  });

  it('local no-limits lifts the per-client socket cap only', async () => {
    const w = await load();
    (w.env as Record<string, unknown>).ROOMS_LOCAL_NO_LIMITS = '1';
    for (let k = 0; k < LOBBY_SOCKETS_PER_CLIENT + 5; k++)
      expect(firstMsg(await w.hub(`v=${v}`, '127.0.0.1'))).toBe('lobby');
    expect(firstMsg(await w.hub(`v=${v}`, '198.51.100.3'))).toBe('lobby');
  });

  it('every hub gets each change at once (no batching)', async () => {
    const w = await load();
    const hubs = await Promise.all([w.hub(), w.hub(`v=${v}`, '198.51.100.2'), w.hub()]);
    const code = codeOf(await create(w, true));
    for (const h of hubs) expect(codes(h)).toEqual([code]);
    // a closed hub is skipped without breaking the others
    w.lobby.ctx.sockets[0].readyState = 3;
    await disconnectCreator(w, code);
    expect(codes(hubs[1])).toEqual([]);
    expect(codes(hubs[0])).toEqual([code]);
  });
});
