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
  LOBBY_CHECK_MAX,
  LOBBY_PURGE_MS,
  LOBBY_RESERVE_MS,
  LOBBY_RESTART_CHECK_MS,
  LOBBY_SALT_KEY,
  LOBBY_SEEN_MS,
  LOBBY_SOCKETS_PER_CLIENT,
  LOBBY_SOCKETS_TOTAL,
  ROOM_LOBBY_RETRY_MS,
  ROOM_RESTART_GRACE_MS,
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
/** A Pexeso room's row kind (protocol 7: game + settings). */
const PX = { game: 'pexeso', settings: { size: 6, set: 'classic' } } as const;
const TR12 = { game: 'trail', settings: { level: 12 } } as const;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

const create = (w: W, pub: boolean, ip?: string, t = tab(), size = 6, set = 'classic') =>
  w.call(`op=create&game=pexeso&size=${size}&set=${set}&public=${pub ? 1 : 0}&tab=${t}`, ip);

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
/** SCRUM-437: a player joins (seat 2) and the creator presses Start: the room stops waiting. */
async function joinAndStart(w: W, code: string) {
  const r = await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.5');
  expect(firstMsg(r)).toBe('state');
  const { room } = w.rooms.get(code)!;
  await room.webSocketMessage(creatorWs(w, code) as never, JSON.stringify({ v, t: 'start' }));
  expect((room as unknown as { state: { phase: string } }).state.phase).toBe('playing');
}

describe('AC8/AC9: the lobby message carries only code, game, settings, players and order', () => {
  it('exact JSON on connect and on a change', async () => {
    const w = await load();
    const hub = await w.hub();
    expect(hub.status).toBe(101);
    expect(raw(hub)).toEqual([`{"v":${v},"t":"lobby","games":[]}`]);
    const a = await create(w, true, undefined, tab(), 10, 'pokemon');
    const code = codeOf(a);
    expect(raw(hub)).toEqual([
      `{"v":${v},"t":"lobby","games":[]}`,
      `{"v":${v},"t":"lobby","games":[{"code":"${code}","game":"pexeso","settings":{"size":10,"set":"pokemon"},"players":1}]}`,
    ]);
    // a hub that connects later gets the same list at once
    const late = await w.hub();
    expect(raw(late)).toEqual([raw(hub)[1]]);
  });

  it('stores per public room only code, game + settings, waiting since, players and listed; nothing about clients', async () => {
    const w = await load();
    const a = await create(w, true, '198.51.100.20');
    expect(Object.keys(stored(w)[0]).sort()).toEqual(
      ['code', 'since', 'listed', 'players', 'kind'].sort(),
    );
    expect(stored(w)[0]).toEqual({
      code: codeOf(a),
      kind: PX,
      since: T0,
      players: 1,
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
    const writes = w.lobby.ctx.storage.writes; // the tag salt, made for the first hub
    const a = await create(w, false);
    await disconnectCreator(w, codeOf(a));
    await w.call(`op=join&code=${codeOf(a)}&tab=${tab()}`, '192.0.2.5');
    expect(raw(hub)).toHaveLength(1);
    expect(w.lobbyCalls.filter((c) => c !== 'fetch')).toEqual([]);
    expect(w.lobby.ctx.storage.writes).toBe(writes);
  });

  it('listed while waiting + creator connected; unlisted on disconnect, relisted on reconnect, removed on Start', async () => {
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
    await joinAndStart(w, code);
    expect(codes(hub)).toEqual([]);
    expect(stored(w)).toEqual([]);
    // [] , [code], [], [code], [code 2 players], []
    expect(raw(hub)).toHaveLength(6);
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
    await w.lobby.obj.update('4321', PX, T0, true, 1);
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
    // the oldest starts: the 13th moves in (the 14th is unlisted)
    await joinAndStart(w, made[0]);
    expect(codes(hub)).toEqual(made.slice(1, 13));
    await disconnectCreator(w, made[1]);
    expect(codes(hub)).toEqual([...made.slice(2, 13), made[14]]);
  });

  it('nothing changed = no storage write, no alarm reset, no send', async () => {
    const w = await load();
    const hub = await w.hub();
    await w.lobby.obj.update('1111', PX, T0, true, 1);
    const writes = w.lobby.ctx.storage.writes;
    const sent = raw(hub).length;
    await w.lobby.obj.update('1111', PX, T0, true, 1);
    await w.lobby.obj.remove('2222');
    await fireLobbyAlarm(w); // nothing due: same alarm, no write
    expect(w.lobby.ctx.storage.writes).toBe(writes + 1); // only the re-set alarm after it fired
    await w.lobby.obj.update('1111', PX, T0, true, 1);
    expect(w.lobby.ctx.storage.writes).toBe(writes + 1);
    expect(raw(hub)).toHaveLength(sent);
    // a second game created later does not move the alarm
    await w.lobby.obj.update('3333', PX, T0 + 1000, true, 1);
    expect(w.lobby.ctx.storage.alarm).toBe(T0 + LOBBY_PURGE_MS);
  });

  it('a restarted Lobby keeps its rows (storage) and sends no duplicate list', async () => {
    const w = await load();
    const hub = await w.hub();
    const code = codeOf(await create(w, true));
    await w.restartLobby();
    const sent = raw(hub).length;
    await w.lobby.obj.update(code, PX, T0, true, 1);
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
    // a join alone keeps it waiting (its place is held); Start frees it
    await w.call(`op=join&code=${made[0]}&tab=${tab()}`, '192.0.2.5');
    expect(firstMsg(await create(w, true))).toBe('slow-down');
    const { room: r0 } = w.rooms.get(made[0])!;
    await r0.webSocketMessage(creatorWs(w, made[0]) as never, JSON.stringify({ v, t: 'start' }));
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
    await joinAndStart(w, made[5]);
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
    await joinAndStart(w2, code); // started: removed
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
    // seats 2 and 3 taken: one seat is left for two parallel listed joins
    for (const ip of ['192.0.2.3', '192.0.2.4'])
      expect(firstMsg(await w.call(`op=join&code=${code}&tab=${tab()}&from=list`, ip))).toBe(
        'state',
      );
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

  it('a protocol 3, 4, 5 or 6 app gets version on /lobby and /ws; a bad query gets bad; no Lobby touched', async () => {
    const w = await load();
    for (const q of ['v=3', 'v=4', 'v=5', 'v=6', '', 'v=8']) {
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
      `v=3&op=create&size=6&set=classic&tab=${tab()}`,
      `v=3&op=join&code=1234&tab=${tab()}`,
      `v=4&op=create&size=6&set=classic&public=1&tab=${tab()}`,
      `v=4&op=join&code=1234&tab=${tab()}&from=list`,
      `v=5&op=create&size=6&set=classic&public=1&tab=${tab()}`,
      `v=5&op=join&code=1234&tab=${tab()}`,
      `v=6&op=create&game=pexeso&size=6&set=classic&public=1&tab=${tab()}`,
      `v=6&op=create&game=trail&level=9&public=1&tab=${tab()}`,
      `v=6&op=join&code=1234&tab=${tab()}`,
    ]) {
      const r = (await w.mod.default.fetch(
        new Request(`https://rooms.test/ws?${query}`, {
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
      const r = await w.call(`op=create&game=pexeso&size=6&set=classic${bad}&tab=${tab()}`);
      expect(firstMsg(r), bad).toBe('bad');
    }
    expect(w.roomCalls()).toBe(0);
  });

  it('the hub socket is accepted with hibernation, tagged by a hash (never the address)', async () => {
    // rv-server #4: a salt whose tag happens to contain the hex digits "198" (about 1 in 140
    // random salts did, and a `not.toContain('198')` check failed then).
    vi.spyOn(crypto, 'getRandomValues').mockImplementationOnce(
      <T extends ArrayBufferView | null>(a: T) => {
        const b = a as unknown as Uint8Array;
        b.fill(0);
        b[0] = 68;
        return a;
      },
    );
    const w = await load();
    await w.hub(`v=${v}`, '198.51.100.44');
    const [ws] = w.lobby.ctx.sockets;
    expect(ws.tags).toHaveLength(1);
    expect(ws.tags[0]).toMatch(/^c:[0-9a-f]{32}$/);
    // the address is not in it (a hex hash may contain the digits "198" by chance; the
    // regex above already rules out the dotted address)
    expect(ws.tags[0]).not.toContain('198.51');
    expect(ws.tags[0]).toContain('198'); // this salt's tag (the old check failed on it)
  });

  it('review #7: the tag is SHA-256 of a random stored salt + the address; stable across Lobby restarts', async () => {
    const w = await load();
    const ip = '198.51.100.44';
    await Promise.all([w.hub(`v=${v}`, ip), w.hub(`v=${v}`, ip)]); // parallel first hubs: one salt
    const salt = w.lobby.ctx.storage.data.get(LOBBY_SALT_KEY) as string;
    expect(salt).toMatch(/^[0-9a-f]{64}$/);
    expect(w.lobby.ctx.storage.writes).toBe(1);
    const [tagA, tagB] = w.lobby.ctx.sockets.map((s) => s.tags[0]);
    expect(tagA).toBe(tagB);
    const sha = async (bytes: BufferSource) =>
      Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).slice(0, 16), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('');
    const saltBytes = Uint8Array.from(salt.match(/../g)!.map((h) => parseInt(h, 16)));
    const addr = new TextEncoder().encode(ip);
    expect(tagA).toBe(`c:${await sha(new Uint8Array([...saltBytes, ...addr]))}`);
    // not the old unsalted hash (reversible over all IPv4 addresses)
    expect(tagA).not.toBe(`c:${await sha(new TextEncoder().encode(`bearmatics-rooms:${ip}`))}`);
    expect(tagA).not.toBe(`c:${await sha(addr)}`);
    // the address itself is never stored; the salt is the only new key
    expect([...w.lobby.ctx.storage.data.keys()]).toEqual([LOBBY_SALT_KEY]);
    expect(JSON.stringify([...w.lobby.ctx.storage.data.values()])).not.toContain('198.51');
    // after a restart the same address gets the same tag (salt from storage, not re-made)
    await w.restartLobby();
    await w.hub(`v=${v}`, ip);
    expect(w.lobby.ctx.sockets[2].tags[0]).toBe(tagA);
    expect(w.lobby.ctx.storage.data.get(LOBBY_SALT_KEY)).toBe(salt);
    // another Lobby (another salt) gives another tag for the same address
    const w2 = await load();
    await w2.hub(`v=${v}`, ip);
    expect(w2.lobby.ctx.sockets[0].tags[0]).not.toBe(tagA);
  });

  it('review #7: the per-client cap still counts hibernated sockets after a Lobby restart', async () => {
    const w = await load();
    for (let k = 0; k < LOBBY_SOCKETS_PER_CLIENT; k++)
      expect(firstMsg(await w.hub(`v=${v}`, '198.51.100.7'))).toBe('lobby');
    await w.restartLobby();
    expect(firstMsg(await w.hub(`v=${v}`, '198.51.100.7'))).toBe('slow-down');
    expect(firstMsg(await w.hub(`v=${v}`, '198.51.100.8'))).toBe('lobby');
  });

  it('any message besides the auto-answered hb closes the socket as bad', async () => {
    const w = await load();
    const hub = await w.hub();
    const [ws] = w.lobby.ctx.sockets;
    await w.lobby.obj.webSocketMessage(ws as never);
    expect(ws.closedWith).toBe(CLOSE.bad);
    expect(hub.webSocket!.got.at(-1)).toEqual({ v, t: 'bad' });
  });

  it('review #2: the 51st socket of one client and the 2,001st in total get slow-down', async () => {
    expect(LOBBY_SOCKETS_PER_CLIENT).toBe(50);
    expect(LOBBY_SOCKETS_TOTAL).toBe(2000);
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
    // rv-server #4: the parallel hubs' address hashes (real crypto.subtle) may finish in any
    // order, so the Lobby may accept hub 2's socket first: make that happen every time.
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    let calls = 0;
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (alg, data) => {
      if (calls++ === 0) for (let k = 0; k < 20; k++) await tick();
      return digest(alg, data);
    });
    const w = await load();
    const hubs = await Promise.all([w.hub(), w.hub(`v=${v}`, '198.51.100.2'), w.hub()]);
    const code = codeOf(await create(w, true));
    for (const h of hubs) expect(codes(h)).toEqual([code]);
    // a closed hub is skipped without breaking the others (close hub 1's own server socket,
    // not the first accepted one: the accept order follows the hashes, see above)
    hubs[0].webSocket!.peer!.readyState = 3;
    await disconnectCreator(w, code);
    expect(codes(hubs[1])).toEqual([]);
    expect(codes(hubs[0])).toEqual([code]);
  });
});

/** Cloudflare drops a fired alarm, then runs the Room's handler. */
async function fireRoomAlarm(w: W, code: string) {
  const r = w.rooms.get(code)!;
  r.ctx.storage.alarm = null;
  await r.room.alarm();
}
const row = (w: W, code: string) => stored(w).find((e) => e.code === code);
const roomAlarm = (w: W, code: string) => w.rooms.get(code)!.ctx.storage.alarm;

describe('review #3/#4/#9: Room -> Lobby failures, replaced sockets, restarts', () => {
  it('a failing update leaves the listing unknown: a new stub, retried by a Room alarm in 5 s', async () => {
    const w = await load();
    const hub = await w.hub();
    w.lobbyFault.fail = (name) => name === 'update';
    const code = codeOf(await create(w, true));
    expect(row(w, code)).toBeUndefined();
    expect(codes(hub)).toEqual([]);
    // the retry is the earliest deadline (the room's own wait ends much later)
    expect(ROOM_LOBBY_RETRY_MS).toBe(5000);
    expect(roomAlarm(w, code)).toBe(T0 + ROOM_LOBBY_RETRY_MS);
    w.lobbyFault.fail = null;
    const gets = w.lobbyFault.gets;
    const broken = w.lobbyFault.brokenCalls;
    vi.setSystemTime(T0 + ROOM_LOBBY_RETRY_MS);
    await fireRoomAlarm(w, code);
    expect(row(w, code)).toMatchObject({ code, listed: true });
    expect(codes(hub)).toEqual([code]);
    // the broken stub was dropped: a new one was made and nothing went through the old one
    expect(w.lobbyFault.gets).toBe(gets + 1);
    expect(w.lobbyFault.brokenCalls).toBe(broken);
    // back to the room's own deadline (end of the wait)
    expect(roomAlarm(w, code)).toBe(T0 + ROOM_WAIT_MS);
  });

  it('while the Lobby keeps failing the Room keeps retrying; the next change resyncs too', async () => {
    const w = await load();
    const hub = await w.hub();
    w.lobbyFault.fail = (name) => name === 'update' || name === 'remove';
    const creator = tab();
    const code = codeOf(await create(w, true, undefined, creator));
    vi.setSystemTime(T0 + ROOM_LOBBY_RETRY_MS);
    await fireRoomAlarm(w, code);
    expect(roomAlarm(w, code)).toBe(T0 + 2 * ROOM_LOBBY_RETRY_MS);
    // the Lobby is back; before the next retry the creator disconnects: that change resyncs
    w.lobbyFault.fail = null;
    await disconnectCreator(w, code);
    expect(row(w, code)).toMatchObject({ code, listed: false });
    expect(codes(hub)).toEqual([]);
    await w.call(`op=join&code=${code}&tab=${creator}`);
    expect(row(w, code)).toMatchObject({ code, listed: true });
    expect(codes(hub)).toEqual([code]);
    // the old retry alarm is harmless: it fires, nothing changes, the room deadline is set again
    const sent = raw(hub).length;
    vi.setSystemTime(T0 + 2 * ROOM_LOBBY_RETRY_MS);
    await fireRoomAlarm(w, code);
    expect(raw(hub)).toHaveLength(sent);
    expect(roomAlarm(w, code)).toBe(T0 + ROOM_WAIT_MS);
  });

  it('a failing remove (creator left) is retried by alarm: no ghost row for 10 min', async () => {
    const w = await load();
    const hub = await w.hub();
    const code = codeOf(await create(w, true));
    expect(codes(hub)).toEqual([code]);
    w.lobbyFault.fail = (name) => name === 'remove';
    const { room, ctx } = w.rooms.get(code)!;
    await room.webSocketMessage(ctx.sockets[0] as never, JSON.stringify({ v, t: 'leave' }));
    expect(ctx.storage.data.size).toBe(0); // the room is deleted
    expect(codes(hub)).toEqual([code]); // ... but the Lobby did not hear it
    expect(ctx.storage.alarm).toBe(T0 + ROOM_LOBBY_RETRY_MS);
    w.lobbyFault.fail = null;
    vi.setSystemTime(T0 + ROOM_LOBBY_RETRY_MS);
    await fireRoomAlarm(w, code);
    expect(codes(hub)).toEqual([]);
    expect(row(w, code)).toBeUndefined();
    expect(ctx.storage.data.size).toBe(0);
  });

  it('a public create whose Lobby row is missing keeps its place in the 30 (frees itself after 60 s)', async () => {
    const w = await load();
    for (let k = 0; k < PUBLIC_WAITING_TOTAL - 1; k++)
      expect(firstMsg(await create(w, true, `198.51.100.${Math.floor(k / 3)}`))).toBe('state');
    w.lobbyFault.fail = (name) => name === 'update';
    const ghost = await create(w, true, '192.0.2.50');
    expect(firstMsg(ghost)).toBe('state');
    expect(row(w, codeOf(ghost))).toBeUndefined();
    expect(ghost.headers.get('x-room-lobby')).toBeNull(); // internal header never reaches browsers
    w.lobbyFault.fail = null;
    // 29 rows + the kept place = 30: full
    expect(firstMsg(await create(w, true, '192.0.2.51'))).toBe('slow-down');
    // the Room's retry adds its row: still 30
    vi.setSystemTime(T0 + ROOM_LOBBY_RETRY_MS);
    await fireRoomAlarm(w, codeOf(ghost));
    expect(row(w, codeOf(ghost))).toMatchObject({ listed: true });
    expect(firstMsg(await create(w, true, '192.0.2.52'))).toBe('slow-down');
    // the kept place frees itself after LOBBY_RESERVE_MS; the 30 rows still fill the total
    vi.setSystemTime(T0 + LOBBY_RESERVE_MS);
    expect(firstMsg(await create(w, true, '192.0.2.53'))).toBe('slow-down');
    await joinAndStart(w, codeOf(ghost));
    expect(firstMsg(await create(w, true, '192.0.2.54'))).toBe('state');
  });

  it('a creator socket replaced by a same-tab rejoin stays listed, even when the old close comes after the new accept', async () => {
    const w = await load();
    const hub = await w.hub();
    const creator = tab();
    const code = codeOf(await create(w, true, undefined, creator));
    const { room, ctx } = w.rooms.get(code)!;
    const old = ctx.sockets[0];
    const updates = w.lobbyCalls.filter((c) => c === 'update').length;
    const back = await w.call(`op=join&code=${code}&tab=${creator}`);
    expect(back.webSocket!.got[0]).toMatchObject({ t: 'state', s: { you: 1 } });
    expect(old.closedWith).toBe(CLOSE.replaced);
    // the old socket's close event arrives only now
    await room.webSocketClose(old as never, CLOSE.replaced);
    expect(codes(hub)).toEqual([code]);
    expect(row(w, code)).toMatchObject({ listed: true });
    expect(w.lobbyCalls.filter((c) => c === 'update')).toHaveLength(updates); // nothing to tell
    // the new socket closes: unlisted
    const now = ctx.sockets.find((s) => s !== old)!;
    now.readyState = 3;
    await room.webSocketClose(now as never, 1006);
    expect(codes(hub)).toEqual([]);
    expect(row(w, code)).toMatchObject({ listed: false });
  });

  it('a disconnect while update(listed) is in flight ends unlisted (calls keep their order)', async () => {
    const w = await load();
    const hub = await w.hub();
    let open!: () => void;
    w.lobbyFault.gate = new Promise<void>((r) => (open = r));
    w.lobbyFault.gated = (name) => name === 'update';
    const creating = create(w, true);
    while (!w.lobbyCalls.includes('update')) await tick();
    const [code] = [...w.rooms.keys()];
    const closing = disconnectCreator(w, code);
    await tick();
    expect(w.lobbyCalls.filter((c) => c === 'update')).toHaveLength(2);
    open();
    await Promise.all([creating, closing]);
    expect(row(w, code)).toMatchObject({ code, listed: false });
    expect(codes(hub)).toEqual([]);
    // the list did show it in between (in order: listed, then unlisted)
    expect(raw(hub).map((m) => (JSON.parse(m) as { games: unknown[] }).games.length)).toEqual([
      0, 1, 0,
    ]);
  });

  it('review #4: a Room restarted while listed with no creator socket unlists itself after 30 s', async () => {
    const w = await load();
    const hub = await w.hub();
    const code = codeOf(await create(w, true));
    expect(roomAlarm(w, code)).toBe(T0 + ROOM_WAIT_MS);
    vi.setSystemTime(T0 + 1000);
    await w.restartRoom(code); // deploy: sockets gone, storage says the creator is present
    expect(ROOM_RESTART_GRACE_MS).toBe(30_000);
    expect(roomAlarm(w, code)).toBe(T0 + 1000 + ROOM_RESTART_GRACE_MS);
    expect(codes(hub)).toEqual([code]); // grace for a normal reconnect
    vi.setSystemTime(T0 + 1000 + ROOM_RESTART_GRACE_MS);
    await fireRoomAlarm(w, code);
    expect(codes(hub)).toEqual([]);
    expect(row(w, code)).toMatchObject({ listed: false }); // still waiting: counts in the total
    expect(roomAlarm(w, code)).toBe(T0 + ROOM_WAIT_MS);
  });

  it('review #4: the creator who reconnects within the grace stays listed; a hibernation wake-up sets no alarm', async () => {
    const w = await load();
    const hub = await w.hub();
    const creator = tab();
    const code = codeOf(await create(w, true, undefined, creator));
    // hibernation wake-up: sockets kept, nothing to do
    const writes = w.rooms.get(code)!.ctx.storage.writes;
    await w.restartRoom(code, true);
    expect(w.rooms.get(code)!.ctx.storage.writes).toBe(writes);
    expect(roomAlarm(w, code)).toBe(T0 + ROOM_WAIT_MS);
    // deploy, the creator comes back in 5 s
    await w.restartRoom(code);
    vi.setSystemTime(T0 + 5000);
    await w.call(`op=join&code=${code}&tab=${creator}`);
    vi.setSystemTime(T0 + ROOM_RESTART_GRACE_MS);
    const sent = raw(hub).length;
    await fireRoomAlarm(w, code);
    expect(codes(hub)).toEqual([code]);
    expect(raw(hub)).toHaveLength(sent);
    expect(roomAlarm(w, code)).toBe(T0 + ROOM_WAIT_MS);
  });
});

describe('QA L3: a restart whose creator never comes back (the Room is never woken)', () => {
  /** A deploy: every Room and the Lobby restart, sockets gone; nothing wakes the Rooms. */
  async function deploy(w: W, codes: string[]) {
    for (const c of codes) w.evictRoom(c);
    await w.restartLobby(true);
  }

  it('a wake-up from hibernation (hubs still connected) checks nothing; a new start inside the 35 s keeps the check time; the alarm wakes a new Lobby that runs it', async () => {
    const w = await load();
    await w.hub(); // a hub stays connected
    const code = codeOf(await create(w, true));
    const writes = w.lobby.ctx.storage.writes;
    await w.restartLobby(); // hibernation: the hub socket is kept
    expect(w.lobby.ctx.storage.alarm).toBe(T0 + LOBBY_PURGE_MS);
    expect(w.lobby.ctx.storage.writes).toBe(writes);
    // a deploy: the creator's room and the hub socket are gone
    vi.setSystemTime(T0 + 1000);
    await deploy(w, [code]);
    expect(w.lobby.ctx.storage.alarm).toBe(T0 + 1000 + LOBBY_RESTART_CHECK_MS);
    // a new hub 10 s later after another hibernation: the check is not pushed further out
    vi.setSystemTime(T0 + 11_000);
    const late = await w.hub();
    await w.restartLobby();
    expect(w.lobby.ctx.storage.alarm).toBe(T0 + 1000 + LOBBY_RESTART_CHECK_MS);
    // the alarm wakes a fresh Lobby (memory gone): it still runs the check
    vi.setSystemTime(T0 + 1000 + LOBBY_RESTART_CHECK_MS);
    await w.restartLobby();
    await fireLobbyAlarm(w);
    expect(w.roomChecks).toEqual([code]);
    expect(codes(late)).toEqual([]);
  });

  it('the Lobby checks each listed room 35 s after its start: no creator socket -> unlisted (still waiting), one RPC each', async () => {
    const w = await load();
    const a = codeOf(await create(w, true));
    const b = codeOf(await create(w, true));
    const priv = codeOf(await create(w, false));
    vi.setSystemTime(T0 + 1000);
    await deploy(w, [a, b, priv]);
    expect(LOBBY_RESTART_CHECK_MS).toBe(35_000);
    expect(w.lobby.ctx.storage.alarm).toBe(T0 + 1000 + LOBBY_RESTART_CHECK_MS);
    const hub = await w.hub(); // a new hub after the restart still sees both (ghosts)
    expect(codes(hub).sort()).toEqual([a, b].sort());
    vi.setSystemTime(T0 + 1000 + LOBBY_RESTART_CHECK_MS);
    await fireLobbyAlarm(w);
    expect(codes(hub)).toEqual([]);
    expect(row(w, a)).toMatchObject({ listed: false }); // still waiting: counts in the total
    expect(row(w, b)).toMatchObject({ listed: false });
    expect(w.roomChecks.sort()).toEqual([a, b].sort()); // the private room is not asked
    // the Room's own grace (set when the check woke it) is done; its alarm = end of the wait
    expect(roomAlarm(w, a)).toBe(T0 + ROOM_WAIT_MS);
    // back to the purge alarm; no second round of checks
    expect(w.lobby.ctx.storage.alarm).toBe(T0 + LOBBY_PURGE_MS);
    vi.setSystemTime(T0 + 60_000);
    await fireLobbyAlarm(w);
    expect(w.roomChecks).toHaveLength(2);
  });

  it('a creator who came back stays listed: no list change, no Room or Lobby row write', async () => {
    const w = await load();
    const creator = tab();
    const code = codeOf(await create(w, true, undefined, creator));
    await deploy(w, [code]);
    // the creator's page reconnects 5 s later (wakes the Room through its join)
    vi.setSystemTime(T0 + 5000);
    await w.call(`op=join&code=${code}&tab=${creator}`);
    const hub = await w.hub();
    const sent = raw(hub).length;
    const rowWrites = w.lobby.ctx.storage.writes;
    const roomWrites = w.rooms.get(code)!.ctx.storage.writes;
    vi.setSystemTime(T0 + LOBBY_RESTART_CHECK_MS);
    await fireLobbyAlarm(w);
    expect(codes(hub)).toEqual([code]);
    expect(raw(hub)).toHaveLength(sent);
    expect(w.rooms.get(code)!.ctx.storage.writes).toBe(roomWrites);
    // the Lobby only re-set its own alarm (the fired one is gone): no row write
    expect(w.lobby.ctx.storage.writes).toBe(rowWrites + 1);
  });

  it('the creator still connected (only the Lobby restarted): check keeps it listed with no writes', async () => {
    const w = await load();
    const code = codeOf(await create(w, true));
    await w.restartLobby();
    const roomWrites = w.rooms.get(code)!.ctx.storage.writes;
    vi.setSystemTime(T0 + LOBBY_RESTART_CHECK_MS);
    await fireLobbyAlarm(w);
    expect(w.roomChecks).toEqual([code]);
    expect(row(w, code)).toMatchObject({ listed: true });
    expect(w.rooms.get(code)!.ctx.storage.writes).toBe(roomWrites);
  });

  it('a row whose room is gone is removed; a failed check changes nothing (purge still ends it)', async () => {
    const w = await load();
    const gone = codeOf(await create(w, true));
    const failing = codeOf(await create(w, true));
    // `gone`: its room was deleted but the Lobby never heard (storage wiped, row left behind)
    w.rooms.get(gone)!.ctx.storage.data.clear();
    await deploy(w, [gone, failing]);
    const room = w.env.ROOM as { get: (id: string) => object };
    const realGet = room.get;
    room.get = (id: string) =>
      id === failing
        ? {
            check: async () => {
              throw new Error('Durable Object reset');
            },
          }
        : realGet(id);
    vi.setSystemTime(T0 + LOBBY_RESTART_CHECK_MS);
    await fireLobbyAlarm(w);
    expect(row(w, gone)).toBeUndefined();
    expect(row(w, failing)).toMatchObject({ listed: true });
    expect(w.lobby.ctx.storage.alarm).toBe(T0 + LOBBY_PURGE_MS);
  });

  it(`at most ${LOBBY_CHECK_MAX} rooms are checked per Lobby start; a Lobby with no listed row sets no alarm`, async () => {
    const w = await load();
    for (let i = 0; i < LOBBY_CHECK_MAX + 5; i++)
      await w.lobby.obj.update(String(1000 + i), PX, T0, true, 1);
    await w.restartLobby();
    vi.setSystemTime(T0 + LOBBY_RESTART_CHECK_MS);
    await fireLobbyAlarm(w);
    expect(w.roomChecks).toHaveLength(LOBBY_CHECK_MAX);
    // (these rooms never existed: 'none' removes them)
    const empty = await load();
    const writes = empty.lobby.ctx.storage.writes;
    await empty.restartLobby();
    expect(empty.lobby.ctx.storage.alarm).toBeNull();
    expect(empty.lobby.ctx.storage.writes).toBe(writes);
  });
});

describe('SCRUM-437: 2-4 seats in the public list (players, listing on/off)', () => {
  type Inner = {
    state: {
      phase: string;
      turn: number;
      game: { cards: readonly string[]; found: readonly boolean[] } | null;
    } | null;
  };
  const rowsOf = (hub: FakeResponse) =>
    (JSON.parse(raw(hub).at(-1)!) as { games: { code: string; players: number }[] }).games;
  const inner = (w: W, code: string) => w.rooms.get(code)!.room as unknown as Inner;
  /** The server end of the socket of `seat` in room `code`. */
  const seatWs = (w: W, code: string, seat: number) =>
    w.rooms
      .get(code)!
      .ctx.sockets.filter((s) => s.tags.includes(`s${seat}`) && s.readyState === 1)[0];
  const send = (w: W, code: string, seat: number, m: object) =>
    w.rooms
      .get(code)!
      .room.webSocketMessage(seatWs(w, code, seat) as never, JSON.stringify({ v, ...m }));
  /** The player on turn finds every pair (paced under the message limit). */
  async function playToEnd(w: W, code: string) {
    for (let guard = 0; inner(w, code).state!.phase === 'playing' && guard < 100; guard++) {
      const g = inner(w, code).state!.game!;
      const i = g.found.findIndex((f) => !f);
      const j = g.cards.findIndex((p, k) => k !== i && p === g.cards[i]);
      for (const k of [i, j]) {
        await send(w, code, inner(w, code).state!.turn, { t: 'flip', i: k });
        vi.setSystemTime(Date.now() + 100);
      }
    }
    expect(inner(w, code).state!.phase).toBe('ended');
  }

  it('players 1 -> 2 -> 3 are pushed at once; at 4 the row is unlisted; a freed seat relists it; Start removes it', async () => {
    const w = await load();
    const hub = await w.hub();
    const code = codeOf(await create(w, true));
    expect(rowsOf(hub)).toEqual([
      { code, game: 'pexeso', settings: { size: 6, set: 'classic' }, players: 1 },
    ]);
    const tabs = [tab(), tab(), tab()];
    await w.call(`op=join&code=${code}&tab=${tabs[0]}`, '192.0.2.5');
    expect(rowsOf(hub)).toEqual([
      { code, game: 'pexeso', settings: { size: 6, set: 'classic' }, players: 2 },
    ]);
    expect(raw(hub).at(-1)).toBe(
      `{"v":${v},"t":"lobby","games":[{"code":"${code}","game":"pexeso","settings":{"size":6,"set":"classic"},"players":2}]}`,
    );
    await w.call(`op=join&code=${code}&tab=${tabs[1]}`, '192.0.2.6');
    expect(rowsOf(hub)).toEqual([
      { code, game: 'pexeso', settings: { size: 6, set: 'classic' }, players: 3 },
    ]);
    await w.call(`op=join&code=${code}&tab=${tabs[2]}`, '192.0.2.7');
    expect(rowsOf(hub)).toEqual([]);
    expect(row(w, code)).toMatchObject({ listed: false, players: 4 }); // still counts in the 30
    // seat 3 leaves the waiting room: a seat is free, listed again with 3
    await send(w, code, 3, { t: 'leave' });
    expect(rowsOf(hub)).toEqual([
      { code, game: 'pexeso', settings: { size: 6, set: 'classic' }, players: 3 },
    ]);
    // Start: gone from the list and from the total
    await send(w, code, 1, { t: 'start' });
    expect(rowsOf(hub)).toEqual([]);
    expect(row(w, code)).toBeUndefined();
  });

  it('nothing visible changed = no Lobby call: a seat that comes back, a start from seat 2', async () => {
    const w = await load();
    const code = codeOf(await create(w, true));
    const t2 = tab();
    await w.call(`op=join&code=${code}&tab=${t2}`, '192.0.2.5');
    const calls = w.lobbyCalls.length;
    const writes = w.lobby.ctx.storage.writes;
    await send(w, code, 2, { t: 'start' }); // ignored
    await w.call(`op=join&code=${code}&tab=${t2}`, '192.0.2.5'); // own seat back (replaced)
    expect(w.lobbyCalls.length).toBe(calls);
    expect(w.lobby.ctx.storage.writes).toBe(writes);
  });

  it('the creator away unlists it; back relists it; the creator Back cancels it for everyone and removes it', async () => {
    const w = await load();
    const hub = await w.hub();
    const creator = tab();
    const code = codeOf(await create(w, true, undefined, creator));
    const p2 = await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.5');
    const p3 = await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.6');
    await disconnectCreator(w, code);
    expect(rowsOf(hub)).toEqual([]);
    expect(row(w, code)).toMatchObject({ listed: false, players: 3 });
    await w.call(`op=join&code=${code}&tab=${creator}`);
    expect(rowsOf(hub)).toEqual([
      { code, game: 'pexeso', settings: { size: 6, set: 'classic' }, players: 3 },
    ]);
    await send(w, code, 1, { t: 'leave' });
    for (const p of [p2, p3]) {
      expect(p.webSocket!.got.at(-1)).toEqual({ v, t: 'cancelled' });
      expect(p.webSocket!.peer!.closedWith).toBe(CLOSE.cancelled);
    }
    expect(rowsOf(hub)).toEqual([]);
    expect(row(w, code)).toBeUndefined();
    expect(w.rooms.get(code)!.ctx.storage.data.size).toBe(0);
  });

  it("Play again relists a public room (same seats, a new wait); review #1: it takes the creator client's public place again", async () => {
    const w = await load();
    const hub = await w.hub();
    const ip = '198.51.100.60';
    const code = codeOf(await create(w, true, ip));
    await joinAndStart(w, code);
    expect(rowsOf(hub)).toEqual([]);
    // the client makes 2 more public games (its first place was freed at Start)
    for (let k = 0; k < PUBLIC_WAITING_PER_CLIENT - 1; k++)
      expect(firstMsg(await create(w, true, ip))).toBe('state');
    vi.setSystemTime(T0 + 60_000);
    await playToEnd(w, code);
    expect(rowsOf(hub).map((g) => g.code)).not.toContain(code);
    await send(w, code, 2, { t: 'again' }); // non-creator first: still ended, not listed
    expect(rowsOf(hub).map((g) => g.code)).not.toContain(code);
    const since = Date.now();
    await send(w, code, 1, { t: 'again' });
    expect(inner(w, code).state!.phase).toBe('waiting');
    expect(rowsOf(hub).find((g) => g.code === code)).toEqual({
      code,
      game: 'pexeso',
      settings: { size: 6, set: 'classic' },
      players: 2,
    });
    expect(row(w, code)).toMatchObject({ since, listed: true, players: 2 });
    // its own client: 2 public waiting by create + this one = 3 places held: a 4th is refused
    expect(firstMsg(await create(w, true, ip))).toBe('slow-down');
  });

  it('a private room stays unlisted after Play again', async () => {
    const w = await load();
    const code = codeOf(await create(w, false));
    await joinAndStart(w, code);
    await playToEnd(w, code);
    await send(w, code, 1, { t: 'again' });
    expect(inner(w, code).state!.phase).toBe('waiting');
    expect(stored(w)).toEqual([]);
    expect(w.lobbyCalls.filter((c) => c !== 'fetch')).toEqual([]);
  });

  it('rows stored by protocol 4 (no players), 5 (no kind) or 6 (no settings) are dropped when the Lobby starts (no crash, not shown)', async () => {
    const w = await load();
    w.lobby.ctx.storage.data.set('g', [
      { code: '4444', size: 6, set: 'classic', created: T0, listed: true },
      { code: '5555', size: 6, set: 'classic', since: T0, players: 2, listed: true },
      { code: '6666', kind: PX, since: T0, players: 2, listed: true },
      { code: '7777', kind: TR12, since: T0 + 1, players: 1, listed: true },
      // protocol 6 rows (settings at the top of the kind)
      {
        code: '1616',
        kind: { game: 'pexeso', size: 6, set: 'classic' },
        since: T0,
        players: 1,
        listed: true,
      },
      { code: '1717', kind: { game: 'trail', level: 12 }, since: T0, players: 1, listed: true },
      // junk settings
      {
        code: '8888',
        kind: { game: 'trail', settings: { level: 13 } },
        since: T0,
        players: 1,
        listed: true,
      },
      {
        code: '9999',
        kind: { game: 'trail', settings: { size: 6 } },
        since: T0,
        players: 1,
        listed: true,
      },
      {
        code: '9998',
        kind: { game: 'trail', settings: { level: 9, x: 1 } },
        since: T0,
        players: 1,
        listed: true,
      },
      {
        code: '9997',
        kind: { game: 'pexeso', settings: { level: 9 } },
        since: T0,
        players: 1,
        listed: true,
      },
      { code: '9996', kind: { game: 'chess', settings: {} }, since: T0, players: 1, listed: true },
      null,
    ]);
    await w.restartLobby(true);
    const hub = await w.hub();
    expect(rowsOf(hub)).toEqual([
      { code: '6666', game: 'pexeso', settings: { size: 6, set: 'classic' }, players: 2 },
      { code: '7777', game: 'trail', settings: { level: 12 }, players: 1 },
    ]);
  });
});
