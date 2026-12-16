// SCRUM-437 review #1/#2: the creator's Play again that reopens the waiting room takes the
// creator client's places again, like a create (10 waiting per client, 3 public per client, 30
// public in total). Fake Cloudflare runtime (rooms/testRuntime.ts) in Node.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PUBLIC_WAITING_PER_CLIENT,
  PUBLIC_WAITING_TOTAL,
  ROOMS_PROTOCOL_VERSION,
  WAITING_ROOMS_PER_CLIENT,
} from '../shared/roomsProtocol';
import type { LobbyEntry } from './lobby';
import { codeOf, firstMsg, installFakeRuntime, load, tab, type FakeResponse } from './testRuntime';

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
type Inner = {
  state: {
    phase: string;
    public: boolean;
    offList?: boolean;
    turn: number;
    game: { cards: readonly string[]; found: readonly boolean[] } | null;
  } | null;
};
const T0 = 1_800_000_000_000;
const ATTACKER = '198.51.100.66';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

const create = (w: W, pub: boolean, ip: string) =>
  w.call(`op=create&game=pexeso&size=6&set=classic&public=${pub ? 1 : 0}&tab=${tab()}`, ip);
const inner = (w: W, code: string) => w.rooms.get(code)!.room as unknown as Inner;
const seatWs = (w: W, code: string, seat: number) =>
  w.rooms
    .get(code)!
    .ctx.sockets.filter((s) => s.tags.includes(`s${seat}`) && s.readyState === 1)[0];
const send = (w: W, code: string, seat: number, m: object) =>
  w.rooms
    .get(code)!
    .room.webSocketMessage(seatWs(w, code, seat) as never, JSON.stringify({ v, ...m }));
const stored = (w: W) => (w.lobby.ctx.storage.data.get('g') ?? []) as LobbyEntry[];

/** Join (seat 2, from `ip`), Start, and the player on turn finds every pair (paced). */
async function joinStartAndEnd(w: W, code: string, ip: string): Promise<FakeResponse> {
  const b = await w.call(`op=join&code=${code}&tab=${tab()}`, ip);
  expect(firstMsg(b)).toBe('state');
  await send(w, code, 1, { t: 'start' });
  expect(inner(w, code).state!.phase).toBe('playing');
  for (let k = 0; inner(w, code).state!.phase === 'playing' && k < 100; k++) {
    const g = inner(w, code).state!.game!;
    const i = g.found.findIndex((f) => !f);
    const j = g.cards.findIndex((p, x) => x !== i && p === g.cards[i]);
    for (const x of [i, j]) {
      await send(w, code, inner(w, code).state!.turn, { t: 'flip', i: x });
      vi.setSystemTime(Date.now() + 100);
    }
  }
  expect(inner(w, code).state!.phase).toBe('ended');
  return b;
}

/** Rooms waiting now: all, public ones that count (not off the list). */
function waiting(w: W) {
  const all = [...w.rooms.keys()].filter((c) => inner(w, c).state?.phase === 'waiting');
  const pub = all.filter((c) => inner(w, c).state!.public && !inner(w, c).state!.offList);
  return { all, pub };
}

describe("review #1/#2: the creator's Play again takes the places again", () => {
  it('the reviewer repro: ONE address loops create public -> join -> Start -> end -> Play again: never more than 3 public / 10 waiting / 30 in the list; another client still creates a public game', async () => {
    let refusedAgain = 0;
    let refusedCreate = 0;
    const w = await load();
    for (let round = 0; round < 40; round++) {
      vi.setSystemTime(T0 + round * 2500);
      // half the rounds public, half private: both caps are tried
      const pub = round % 2 === 0;
      const a = await create(w, pub, ATTACKER);
      if (firstMsg(a) !== 'state') {
        expect(firstMsg(a)).toBe('slow-down');
        refusedCreate++;
        continue;
      }
      const code = codeOf(a);
      const b = await joinStartAndEnd(w, code, ATTACKER);
      const seen = b.webSocket!.got.length;
      await send(w, code, 1, { t: 'again' });
      const last = a.webSocket!.got.at(-1)!;
      if (last.t === 'again-slow-down') {
        refusedAgain++;
        // not terminal: the socket stays open; the room stays ended; the others are told nothing
        expect(a.webSocket!.peer!.closedWith).toBeUndefined();
        expect(inner(w, code).state!.phase).toBe('ended');
        expect(b.webSocket!.got.length).toBe(seen);
      } else expect(inner(w, code).state!.phase).toBe('waiting');
      const now = waiting(w);
      expect(now.all.length).toBeLessThanOrEqual(WAITING_ROOMS_PER_CLIENT);
      expect(now.pub.length).toBeLessThanOrEqual(PUBLIC_WAITING_PER_CLIENT);
      expect(stored(w).length).toBeLessThanOrEqual(PUBLIC_WAITING_TOTAL);
    }
    expect(waiting(w).all.length).toBe(WAITING_ROOMS_PER_CLIENT);
    expect(waiting(w).pub.length).toBe(PUBLIC_WAITING_PER_CLIENT);
    expect(stored(w).length).toBe(PUBLIC_WAITING_PER_CLIENT);
    // the loop is stopped by the caps (creates refused; a Play again refusal is tested below)
    expect(refusedCreate).toBeGreaterThan(20);
    expect(refusedAgain).toBe(0);
    // another client's public create still works
    expect(firstMsg(await create(w, true, '203.0.113.10'))).toBe('state');
  });

  it('a refused Play again (client already has 10 waiting): again-slow-down to the creator only, socket open, no write; the room stays ended (a stranger gets full); after one of them starts, Play again works', async () => {
    const w = await load();
    const a = await create(w, false, ATTACKER);
    const code = codeOf(a);
    const b = await joinStartAndEnd(w, code, '192.0.2.5');
    const others: string[] = [];
    for (let k = 0; k < WAITING_ROOMS_PER_CLIENT; k++) {
      const r = await create(w, false, ATTACKER);
      expect(firstMsg(r)).toBe('state');
      others.push(codeOf(r));
    }
    expect(firstMsg(await create(w, false, ATTACKER))).toBe('slow-down');
    const ctx = w.rooms.get(code)!.ctx;
    const writes = ctx.storage.writes;
    const seen = b.webSocket!.got.length;
    await send(w, code, 1, { t: 'again' });
    expect(a.webSocket!.got.at(-1)).toEqual({ v, t: 'again-slow-down' });
    expect(a.webSocket!.peer!.closedWith).toBeUndefined();
    expect(seatWs(w, code, 1)).toBeDefined();
    expect(inner(w, code).state!.phase).toBe('ended');
    expect(ctx.storage.writes).toBe(writes);
    expect(b.webSocket!.got.length).toBe(seen);
    expect(firstMsg(await w.call(`op=join&code=${code}&tab=${tab()}`, '203.0.113.10'))).toBe(
      'full',
    );
    // one of the 10 starts (its place is paused): the creator's Play again now reopens
    const x = others[0];
    expect(firstMsg(await w.call(`op=join&code=${x}&tab=${tab()}`, '192.0.2.6'))).toBe('state');
    await send(w, x, 1, { t: 'start' });
    await send(w, code, 1, { t: 'again' });
    expect(inner(w, code).state!.phase).toBe('waiting');
    expect(a.webSocket!.got.at(-1)).toMatchObject({ t: 'state', ev: { k: 'again', seat: 1 } });
    // the reopened room holds a place again: the 11th waiting room is refused
    expect(firstMsg(await create(w, false, ATTACKER))).toBe('slow-down');
    // the creator's Back cancels it: its place is free again
    await send(w, code, 1, { t: 'leave' });
    expect(firstMsg(await create(w, false, ATTACKER))).toBe('state');
  });

  it('a public Play again over the per-client public cap (3) is refused the same way', async () => {
    const w = await load();
    const a = await create(w, true, ATTACKER);
    const code = codeOf(a);
    await joinStartAndEnd(w, code, '192.0.2.5');
    for (let k = 0; k < PUBLIC_WAITING_PER_CLIENT; k++)
      expect(firstMsg(await create(w, true, ATTACKER))).toBe('state');
    const rows = stored(w).length;
    await send(w, code, 1, { t: 'again' });
    expect(a.webSocket!.got.at(-1)).toEqual({ v, t: 'again-slow-down' });
    expect(inner(w, code).state!.phase).toBe('ended');
    expect(stored(w).length).toBe(rows);
    // a private room of the same client still fits (3 waiting < 10): the waiting place was
    // given back when the public one was refused
    for (let k = 0; k < WAITING_ROOMS_PER_CLIENT - PUBLIC_WAITING_PER_CLIENT; k++)
      expect(firstMsg(await create(w, false, ATTACKER))).toBe('state');
    expect(firstMsg(await create(w, false, ATTACKER))).toBe('slow-down');
  });

  it('the 30 public games are full: the reopened room waits OFF the list (counts nothing, the code still works); its public place is given back', async () => {
    const w = await load();
    const a = await create(w, true, ATTACKER);
    const code = codeOf(a);
    await joinStartAndEnd(w, code, '192.0.2.5');
    const fillers: string[] = [];
    for (let k = 0; k < PUBLIC_WAITING_TOTAL; k++) {
      const r = await create(w, true, `203.0.113.${k + 1}`);
      expect(firstMsg(r)).toBe('state');
      fillers.push(codeOf(r));
    }
    expect(stored(w)).toHaveLength(PUBLIC_WAITING_TOTAL);
    await send(w, code, 1, { t: 'again' });
    expect(inner(w, code).state).toMatchObject({ phase: 'waiting', offList: true });
    expect(a.webSocket!.got.at(-1)).toMatchObject({ t: 'state', ev: { k: 'again', seat: 1 } });
    expect(stored(w)).toHaveLength(PUBLIC_WAITING_TOTAL);
    expect(stored(w).map((e) => e.code)).not.toContain(code);
    // a friend with the code still gets in
    const f = await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.9');
    expect(firstMsg(f)).toBe('state');
    expect(stored(w).map((e) => e.code)).not.toContain(code);
    // 3 fillers go: the client has 3 public places free again (the off-list room holds none)
    for (const c of fillers.slice(0, 3)) await send(w, c, 1, { t: 'leave' });
    for (let k = 0; k < PUBLIC_WAITING_PER_CLIENT; k++)
      expect(firstMsg(await create(w, true, ATTACKER))).toBe('state');
    expect(stored(w)).toHaveLength(PUBLIC_WAITING_TOTAL);
    // Start, end and Play again of the off-list room: tried for the list again (full: off again)
    await send(w, code, 1, { t: 'start' });
    expect(inner(w, code).state!.phase).toBe('playing');
  });

  it('the Guard restarted during the game (memory lost): the Play again counts like a fresh take for the creator client (key from its socket)', async () => {
    const w = await load();
    const a = await create(w, false, ATTACKER);
    const code = codeOf(a);
    await joinStartAndEnd(w, code, '192.0.2.5');
    w.restartGuard();
    const others: string[] = [];
    for (let k = 0; k < WAITING_ROOMS_PER_CLIENT; k++) {
      const r = await create(w, false, ATTACKER);
      expect(firstMsg(r)).toBe('state');
      others.push(codeOf(r));
    }
    await send(w, code, 1, { t: 'again' });
    expect(a.webSocket!.got.at(-1)).toEqual({ v, t: 'again-slow-down' });
    expect(inner(w, code).state!.phase).toBe('ended');
    // one of the 10 is cancelled (creator Back): a place is free; Play again takes it
    await send(w, others[0], 1, { t: 'leave' });
    await send(w, code, 1, { t: 'again' });
    expect(inner(w, code).state!.phase).toBe('waiting');
    expect(firstMsg(await create(w, false, ATTACKER))).toBe('slow-down');
    // another client is not affected
    expect(firstMsg(await create(w, false, '203.0.113.10'))).toBe('state');
  });

  it('the client key on the socket is a salted hash: never the address, the same after a Guard restart; the salt is the only thing the Guard stores', async () => {
    const w = await load();
    const a = await create(w, false, ATTACKER);
    const code = codeOf(a);
    const key = (seatWs(w, code, 1).deserializeAttachment() as { key: string }).key;
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    const h = new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(`bearmatics-rooms:${ATTACKER}`),
      ),
    );
    const unsalted = Array.from(h.slice(0, 16), (x) => x.toString(16).padStart(2, '0')).join('');
    expect(key).not.toBe(unsalted);
    expect([...w.guardCtx.storage.data.keys()]).toEqual(['salt']);
    // a joiner's socket keeps no key
    await w.call(`op=join&code=${code}&tab=${tab()}`, '192.0.2.5');
    expect(seatWs(w, code, 2).deserializeAttachment()).toEqual({ seat: 2 });
    // a browser cannot set it: a `client` in its address is not passed on to the room
    const r = await w.call(
      `op=create&game=pexeso&size=6&set=classic&public=0&tab=${tab()}&client=${'0'.repeat(32)}`,
      ATTACKER,
    );
    expect(firstMsg(r)).toBe('state');
    expect(seatWs(w, codeOf(r), 1).deserializeAttachment()).toEqual({ seat: 1, key });
    // the local no-limits server keeps no key at all
    const free = await load();
    (free.env as unknown as { ROOMS_LOCAL_NO_LIMITS: string }).ROOMS_LOCAL_NO_LIMITS = '1';
    const l = await free.call(
      `op=create&game=pexeso&size=6&set=classic&public=0&tab=${tab()}`,
      '127.0.0.1',
    );
    expect(seatWs(free, codeOf(l), 1).deserializeAttachment()).toEqual({ seat: 1 });
  });

  it('two Play again messages of the creator at once: one reopen, one place, one Lobby row', async () => {
    const w = await load();
    const a = await create(w, true, ATTACKER);
    const code = codeOf(a);
    await joinStartAndEnd(w, code, '192.0.2.5');
    await Promise.all([send(w, code, 1, { t: 'again' }), send(w, code, 1, { t: 'again' })]);
    expect(inner(w, code).state!.phase).toBe('waiting');
    expect(stored(w).filter((e) => e.code === code)).toHaveLength(1);
    // 1 public place taken: 2 more public creates fit, the 3rd does not
    for (let k = 0; k < PUBLIC_WAITING_PER_CLIENT - 1; k++)
      expect(firstMsg(await create(w, true, ATTACKER))).toBe('state');
    expect(firstMsg(await create(w, true, ATTACKER))).toBe('slow-down');
  });
});
