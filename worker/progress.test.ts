// SCRUM-117 points against a real local D1: limits, counting once, deletion.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SESSION_COOKIE } from './accounts';
import { type Env } from './api';
import { apiCaller, read } from './testApi';
import { freshDb } from './testDb';
import { slovakDay } from '../shared/slovakDay';

let db: Awaited<ReturnType<typeof freshDb>>;
let env: Env;

beforeAll(async () => {
  db = await freshDb();
  env = { DB: db.DB };
}, 60_000);
afterAll(() => db?.dispose());

const api = apiCaller(() => env);

let users = 0;
async function newPlayer(): Promise<string> {
  users++;
  const response = await api('/api/auth/signup', {
    body: {
      username: `player${users}x`,
      key: 'ab'.repeat(32),
      nickname: 'Bear',
      look: { fur: 0, background: 0, head: 0, neck: 0, eyes: 0 },
      parentConfirmed: true,
    },
  });
  expect(response.status).toBe(201);
  const match = new RegExp(`${SESSION_COOKIE}=([0-9a-f]+)`).exec(
    response.headers.get('set-cookie') ?? '',
  );
  return `${SESSION_COOKIE}=${match![1]}`;
}

const start = (cookie: string, size: unknown = 10) =>
  api('/api/progress/lessons', { body: { size }, cookie });
const finish = (cookie: string, body: Record<string, unknown>) =>
  api('/api/progress/lessons/finish', { body, cookie });
const total = async (cookie: string) => (await read(await api('/api/progress', { cookie }))).points;

async function lesson(cookie: string, size = 10): Promise<string> {
  const response = await start(cookie, size);
  expect(response.status).toBe(201);
  return (await read(response)).lessonId;
}

describe('points (SCRUM-117)', () => {
  it('needs a signed-in player', async () => {
    expect((await api('/api/progress')).status).toBe(401);
    expect((await api('/api/progress/lessons', { body: { size: 10 } })).status).toBe(401);
    expect(
      (await api('/api/progress/lessons/finish', { body: { lessonId: 'a'.repeat(32) } })).status,
    ).toBe(401);
  });

  it('starts at 0 and adds the points of a finished lesson once', async () => {
    const cookie = await newPlayer();
    expect(await total(cookie)).toBe(0);
    const id = await lesson(cookie);
    const first = await finish(cookie, { lessonId: id, size: 10, points: 7 });
    expect(first.status).toBe(200);
    expect(await read(first)).toMatchObject({ points: 7, added: 7 });
    expect(await read(await finish(cookie, { lessonId: id, size: 10, points: 7 }))).toMatchObject({
      points: 7,
      added: 0,
    });
    const second = await lesson(cookie, 5);
    await finish(cookie, { lessonId: second, size: 5, points: 5 });
    expect(await total(cookie)).toBe(12);
  });

  it('counts parallel saves of one lesson once', async () => {
    const cookie = await newPlayer();
    const id = await lesson(cookie, 20);
    const replies = await Promise.all(
      Array.from({ length: 12 }, () => finish(cookie, { lessonId: id, size: 20, points: 20 })),
    );
    const added = (await Promise.all(replies.map(read))).map((r) => r.added);
    expect(added.filter((n) => n === 20)).toHaveLength(1);
    expect(await total(cookie)).toBe(20);
  });

  it('rejects more points than the lesson size, wrong sizes and unknown lessons', async () => {
    const cookie = await newPlayer();
    const id = await lesson(cookie, 5);
    for (const body of [
      { lessonId: id, size: 5, points: 13 },
      { lessonId: id, size: 5, points: -1 },
      { lessonId: id, size: 5, points: 2.5 },
      { lessonId: id, size: 5, points: '5' },
      { lessonId: id, size: 10, points: 4 },
      { lessonId: id, size: 7, points: 1 },
      { lessonId: 'nope', size: 5, points: 1 },
    ])
      expect((await finish(cookie, body)).status, JSON.stringify(body)).toBe(400);
    expect((await start(cookie, 7)).status).toBe(400);
    expect((await start(cookie, '10')).status).toBe(400);
    expect((await finish(cookie, { lessonId: 'f'.repeat(32), size: 5, points: 1 })).status).toBe(
      404,
    );
    expect(await total(cookie)).toBe(0);
  });

  // SCRUM-202: the app multiplies first-try points (x0.25 ... x1.5, rounded up), so a normal
  // lesson gives up to ceil(1.5 x size): 8 / 15 / 30 (SCRUM-309 raised the limit, below).
  it('accepts the normal maximum ceil(1.5 x size) points', async () => {
    const cookie = await newPlayer();
    for (const [size, most] of [
      [5, 8],
      [10, 15],
      [20, 30],
    ] as const) {
      const id = await lesson(cookie, size);
      const ok = await finish(cookie, { lessonId: id, size, points: most });
      expect(ok.status, `${size}: ${most}`).toBe(200);
      expect(await read(ok)).toMatchObject({ added: most });
    }
    expect(await total(cookie)).toBe(8 + 15 + 30);
  });

  // SCRUM-309: "Bear picks a game" gives x1.5 on top of the table (up to x1.5 x 1.5 = 9/4), so a
  // lesson can give up to ceil(9/4 x size): 12 / 23 / 45.
  it('accepts up to ceil(9/4 x size) points (12 / 23 / 45) and rejects 13 / 24 / 46', async () => {
    const cookie = await newPlayer();
    for (const [size, most] of [
      [5, 12],
      [10, 23],
      [20, 45],
    ] as const) {
      const id = await lesson(cookie, size);
      const tooMany = await finish(cookie, { lessonId: id, size, points: most + 1 });
      expect(tooMany.status, `${size}: ${most + 1}`).toBe(400);
      const ok = await finish(cookie, { lessonId: id, size, points: most });
      expect(ok.status, `${size}: ${most}`).toBe(200);
      expect(await read(ok)).toMatchObject({ added: most });
    }
    expect(await total(cookie)).toBe(12 + 23 + 45);
  });

  // SCRUM-324: Pexeso saves its pair count (6 / 10 / 15) as the size, capped like any lesson at
  // ceil(9/4 x size) = 14 / 23 / 34.
  it('accepts Pexeso sizes 6 / 10 / 15 up to 14 / 23 / 34 points and rejects 15 / 24 / 35', async () => {
    const cookie = await newPlayer();
    for (const [size, most] of [
      [6, 14],
      [10, 23],
      [15, 34],
    ] as const) {
      const id = await lesson(cookie, size);
      const tooMany = await finish(cookie, { lessonId: id, size, points: most + 1 });
      expect(tooMany.status, `${size}: ${most + 1}`).toBe(400);
      const ok = await finish(cookie, { lessonId: id, size, points: most });
      expect(ok.status, `${size}: ${most}`).toBe(200);
      expect(await read(ok)).toMatchObject({ added: most });
    }
    expect(await total(cookie)).toBe(14 + 23 + 34);
    for (const size of [4, 7, 12, 16, 30]) expect((await start(cookie, size)).status).toBe(400);
  });

  it('tells the app the Slovak day (SCRUM-202 play counts change at Slovak midnight)', async () => {
    const cookie = await newPlayer();
    const day = slovakDay(Date.now());
    expect(await read(await api('/api/progress', { cookie }))).toMatchObject({ day });
    const id = await lesson(cookie, 5);
    expect(await read(await finish(cookie, { lessonId: id, size: 5, points: 1 }))).toMatchObject({
      day,
    });
  });

  it("never counts another player's lesson", async () => {
    const owner = await newPlayer();
    const other = await newPlayer();
    const id = await lesson(owner);
    expect((await finish(other, { lessonId: id, size: 10, points: 10 })).status).toBe(404);
    expect(await total(other)).toBe(0);
  });

  it('only counts lessons started in the last 2 days, and forgets older lesson IDs', async () => {
    const cookie = await newPlayer();
    const id = await lesson(cookie);
    await env.DB.prepare('UPDATE lessons SET started_at = ? WHERE id = ?')
      .bind(Date.now() - 2 * 24 * 60 * 60 * 1000 - 1000, id)
      .run();
    expect((await finish(cookie, { lessonId: id, size: 10, points: 3 })).status).toBe(404);
    await lesson(cookie); // a new start clears expired lesson IDs
    expect(await env.DB.prepare('SELECT 1 FROM lessons WHERE id = ?').bind(id).first()).toBeNull();
  });

  it('needs our own Origin for writes', async () => {
    const cookie = await newPlayer();
    const forged = await api('/api/progress/lessons', {
      body: { size: 10 },
      cookie,
      origin: 'https://evil.test',
    });
    expect(forged.status).toBe(403);
  });

  it('deleting the account removes its points and lesson IDs', async () => {
    const cookie = await newPlayer();
    const id = await lesson(cookie);
    await finish(cookie, { lessonId: id, size: 10, points: 4 });
    await lesson(cookie);
    const accountId = (await env.DB.prepare(
      'SELECT account_id FROM progress p JOIN lessons l USING (account_id) WHERE l.id = ?',
    )
      .bind(id)
      .first<{ account_id: string }>())!.account_id;
    expect((await api('/api/me', { method: 'DELETE', body: {}, cookie })).status).toBe(200);
    for (const table of ['progress', 'lessons'])
      expect(
        await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE account_id = ?`)
          .bind(accountId)
          .first('n'),
      ).toBe(0);
  });
});

describe('account deleted while a points request runs (QA124 OBS-1)', () => {
  // The session was valid when read, then the account is deleted (another device) before the
  // write: the foreign key fails. That is "not signed in" (401), not a server error.
  async function racing(cookie: string, sqlStart: string) {
    const accountId = (await env.DB.prepare('SELECT id FROM accounts WHERE username = ?')
      .bind(`player${users}x`)
      .first<{ id: string }>())!.id;
    let armed = false;
    const real = env.DB;
    const db = Object.create(real) as D1Database;
    db.prepare = (sql: string) => {
      if (sql.trim().startsWith(sqlStart)) armed = true;
      return real.prepare(sql);
    };
    db.batch = async (statements) => {
      if (armed) {
        armed = false;
        await real.prepare('DELETE FROM accounts WHERE id = ?').bind(accountId).run();
      }
      return real.batch(statements);
    };
    return { db, cookie };
  }

  it('lesson start answers 401', async () => {
    const cookie = await newPlayer();
    const { db } = await racing(cookie, 'INSERT INTO lessons');
    const saved = env;
    env = { DB: db };
    try {
      const response = await start(cookie, 10);
      expect(response.status).toBe(401);
      expect(await read(response)).toEqual({ error: 'not_signed_in' });
    } finally {
      for (const table of ['lessons', 'progress'])
        expect(
          await env.DB.prepare(
            `SELECT COUNT(*) AS n FROM ${table} WHERE account_id NOT IN (SELECT id FROM accounts)`,
          ).first('n'),
        ).toBe(0);
      env = saved;
    }
  });

  it('lesson finish answers 401', async () => {
    const cookie = await newPlayer();
    const id = await lesson(cookie, 10);
    const { db } = await racing(cookie, 'INSERT INTO progress');
    const saved = env;
    env = { DB: db };
    try {
      const response = await finish(cookie, { lessonId: id, size: 10, points: 3 });
      expect(response.status).toBe(401);
    } finally {
      env = saved;
    }
    for (const table of ['lessons', 'progress'])
      expect(
        await env.DB.prepare(
          `SELECT COUNT(*) AS n FROM ${table} WHERE account_id NOT IN (SELECT id FROM accounts)`,
        ).first('n'),
      ).toBe(0);
  });
});

describe('streak (SCRUM-118) through the API', () => {
  const day = (offset: number) => {
    const ms = Date.now() + offset * 86_400_000;
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bratislava' }).format(ms);
  };
  async function accountOf(cookie: string) {
    void cookie;
    return (await env.DB.prepare('SELECT id FROM accounts WHERE username = ?')
      .bind(`player${users}x`)
      .first<{ id: string }>())!.id;
  }
  const setRow = (
    id: string,
    points: number,
    streak: number,
    lastDay: string | null,
    offerDay: string | null = null,
  ) =>
    env.DB.prepare(
      'UPDATE progress SET points = ?, streak = ?, last_day = ?, offer_day = ? WHERE account_id = ?',
    )
      .bind(points, streak, lastDay, offerDay, id)
      .run();
  const play = async (cookie: string, points = 5) => {
    const id = await lesson(cookie, 5);
    return read(await finish(cookie, { lessonId: id, size: 5, points }));
  };
  const progress = async (cookie: string) => read(await api('/api/progress', { cookie }));

  it('first lesson -> streak 1; same day again -> still 1; saved twice -> once', async () => {
    const cookie = await newPlayer();
    expect(await progress(cookie)).toEqual({
      points: 0,
      streak: 0,
      frozen: false,
      today: false,
      day: slovakDay(Date.now()),
    });
    const id = await lesson(cookie, 5);
    expect(await read(await finish(cookie, { lessonId: id, size: 5, points: 5 }))).toEqual({
      points: 5,
      streak: 1,
      frozen: false,
      today: true,
      day: slovakDay(Date.now()),
      added: 5,
      warmUp: null,
      streakBefore: 0,
    });
    expect(await read(await finish(cookie, { lessonId: id, size: 5, points: 5 }))).toMatchObject({
      streak: 1,
      added: 0,
      warmUp: null,
      streakBefore: 1,
    });
    expect(await play(cookie)).toMatchObject({ points: 10, streak: 1, streakBefore: 1 });
  });

  // SCRUM-467 AC5 (fails on main e316132: there the lesson returned an offer and kept the day).
  it('SCRUM-467: the example, 12 days, 2 missed, 140 points -> warm-up pays 14, streak stays 12', async () => {
    const cookie = await newPlayer();
    await play(cookie, 0);
    const id = await accountOf(cookie);
    await setRow(id, 10, 4, day(-1));
    expect(await play(cookie)).toMatchObject({ streak: 5, warmUp: null, streakBefore: 4 });
    await setRow(id, 135, 12, day(-3));
    expect(await progress(cookie)).toMatchObject({ streak: 12, frozen: true });
    expect(await play(cookie, 5)).toEqual({
      points: 126,
      streak: 12,
      frozen: false,
      today: true,
      day: slovakDay(Date.now()),
      added: 5,
      warmUp: { cost: 14, missed: 2 },
      streakBefore: 12,
    });
    expect(await progress(cookie)).toMatchObject({ points: 126, streak: 12, today: true });
    // A second lesson the same day: no second payment, no +1.
    expect(await play(cookie, 4)).toMatchObject({
      points: 130,
      streak: 12,
      added: 4,
      warmUp: null,
      streakBefore: 12,
    });
    // The day after the warm-up: +1 as usual.
    await env.DB.prepare('UPDATE progress SET last_day = ? WHERE account_id = ?')
      .bind(day(-1), id)
      .run();
    expect(await play(cookie, 2)).toMatchObject({
      points: 132,
      streak: 13,
      warmUp: null,
      streakBefore: 12,
    });
  });

  it('SCRUM-467: 1 and 7 missed days warm up; 8 missed -> 1 without warm-up; 0 points -> 1', async () => {
    const cookie = await newPlayer();
    await play(cookie, 0);
    const id = await accountOf(cookie);
    await setRow(id, 50, 6, day(-2));
    expect(await play(cookie)).toMatchObject({
      points: 50,
      streak: 6,
      today: true,
      warmUp: { cost: 5, missed: 1 },
      streakBefore: 6,
    });
    await setRow(id, 1000, 9, day(-8));
    expect(await play(cookie, 0)).toMatchObject({
      points: 930,
      streak: 9,
      warmUp: { cost: 70, missed: 7 },
    });
    await setRow(id, 50, 6, day(-9));
    expect(await play(cookie)).toMatchObject({
      points: 55,
      streak: 1,
      warmUp: null,
      streakBefore: 0,
    });
    await setRow(id, 0, 6, day(-2));
    expect(await play(cookie, 0)).toMatchObject({
      points: 0,
      streak: 1,
      warmUp: null,
      streakBefore: 0,
    });
    // 1 point is enough: the cost is 1 and the total ends at 0, never below.
    await setRow(id, 0, 6, day(-2));
    expect(await play(cookie, 1)).toMatchObject({
      points: 0,
      streak: 6,
      warmUp: { cost: 1, missed: 1 },
    });
  });

  it('SCRUM-467: a stored unanswered offer of the old version is ignored (warm-up) and cleared', async () => {
    const cookie = await newPlayer();
    await play(cookie, 0);
    const id = await accountOf(cookie);
    // Old app: lesson 2 days ago on a frozen streak, the offer left unanswered (no midnight rule).
    await setRow(id, 100, 3, day(-4), day(-2));
    expect(await progress(cookie)).toMatchObject({ streak: 3, frozen: true });
    expect(await play(cookie, 5)).toMatchObject({
      points: 95,
      streak: 3,
      warmUp: { cost: 10, missed: 3 },
      streakBefore: 3,
    });
    const row = await env.DB.prepare('SELECT offer_day FROM progress WHERE account_id = ?')
      .bind(id)
      .first<{ offer_day: string | null }>();
    expect(row?.offer_day).toBeNull();
    // Today's offer of the old version: the next lesson today warms up too.
    await setRow(id, 100, 3, day(-3), day(0));
    expect(await play(cookie, 0)).toMatchObject({
      points: 90,
      streak: 3,
      warmUp: { cost: 10, missed: 2 },
    });
  });

  it('a repeated save of a warm-up lesson pays nothing again', async () => {
    const cookie = await newPlayer();
    await play(cookie, 0);
    const id = await accountOf(cookie);
    await setRow(id, 100, 3, day(-3));
    const lessonId = await lesson(cookie, 5);
    const first = await read(await finish(cookie, { lessonId, size: 5, points: 5 }));
    expect(first).toMatchObject({ points: 95, streak: 3, warmUp: { cost: 10, missed: 2 } });
    const repeat = await read(await finish(cookie, { lessonId, size: 5, points: 5 }));
    expect(repeat).toMatchObject({
      points: 95,
      streak: 3,
      added: 0,
      warmUp: null,
      streakBefore: 3,
    });
  });

  it('parallel lessons on a new day add one day only', async () => {
    const cookie = await newPlayer();
    await play(cookie, 0);
    const id = await accountOf(cookie);
    await setRow(id, 10, 4, day(-1));
    const ids = await Promise.all(Array.from({ length: 6 }, () => lesson(cookie, 5)));
    await Promise.all(ids.map((lessonId) => finish(cookie, { lessonId, size: 5, points: 1 })));
    expect(await progress(cookie)).toEqual({
      points: 16,
      streak: 5,
      frozen: false,
      today: true,
      day: slovakDay(Date.now()),
    });
  });

  it('SCRUM-467: parallel lessons on a frozen streak pay the warm-up once', async () => {
    const cookie = await newPlayer();
    await play(cookie, 0);
    const id = await accountOf(cookie);
    await setRow(id, 200, 7, day(-3));
    const ids = await Promise.all(Array.from({ length: 6 }, () => lesson(cookie, 5)));
    const replies = await Promise.all(
      ids.map(async (lessonId) => read(await finish(cookie, { lessonId, size: 5, points: 1 }))),
    );
    expect(replies.filter((r) => r.warmUp).map((r) => r.warmUp)).toEqual([{ cost: 20, missed: 2 }]);
    expect(await progress(cookie)).toMatchObject({ points: 186, streak: 7, today: true });
  });

  it('SCRUM-467: the old unlock answer route is gone (404, nothing changes)', async () => {
    const cookie = await newPlayer();
    await play(cookie, 0);
    const id = await accountOf(cookie);
    await setRow(id, 100, 4, day(-3), day(0));
    const old = await api('/api/progress/streak', { body: { unlock: true, cost: 10 }, cookie });
    expect(old.status).toBe(404);
    expect(await read(old)).toEqual({ error: 'not_found' });
    expect(await progress(cookie)).toMatchObject({ points: 100, streak: 4, frozen: true });
  });
});

describe('2-player Pexeso games (SCRUM-373)', () => {
  const duo = async (cookie: string, size = 6) => {
    const response = await api('/api/progress/lessons', { body: { size, kind: 'duo' }, cookie });
    expect(response.status).toBe(201);
    return (await read(response)).lessonId as string;
  };

  it('a game is its own kind: win/draw 2, loss 1, counted once, a played day', async () => {
    const cookie = await newPlayer();
    const win = await duo(cookie);
    const body = { lessonId: win, size: 6, kind: 'duo', points: 2 };
    expect(await read(await finish(cookie, body))).toMatchObject({
      points: 2,
      added: 2,
      streak: 1,
      today: true,
    });
    expect(await read(await finish(cookie, body))).toMatchObject({ added: 0 });
    const loss = await duo(cookie, 15);
    expect(
      await read(await finish(cookie, { lessonId: loss, size: 15, kind: 'duo', points: 1 })),
    ).toMatchObject({ points: 3, added: 1 });
  });

  it('a game gives only 1 or 2 points and never mixes with a lesson', async () => {
    const cookie = await newPlayer();
    const id = await duo(cookie, 10);
    for (const points of [0, 3, 5, 1.5]) {
      const response = await finish(cookie, { lessonId: id, size: 10, kind: 'duo', points });
      expect(response.status).toBe(400);
    }
    // A game's ID cannot be saved as a lesson, nor a Pexeso lesson's ID as a game.
    expect((await finish(cookie, { lessonId: id, size: 10, points: 2 })).status).toBe(400);
    const pexeso = await lesson(cookie, 10);
    const asGame = { lessonId: pexeso, size: 10, kind: 'duo', points: 2 };
    expect((await finish(cookie, asGame)).status).toBe(400);
    expect(await total(cookie)).toBe(0);
  });

  it('migration 0008: rows of older apps (no kind) are lessons; only lesson/duo are stored', async () => {
    const cookie = await newPlayer();
    const id = await lesson(cookie, 5);
    const row = await env.DB.prepare('SELECT kind FROM lessons WHERE id = ?')
      .bind(id)
      .first<{ kind: string }>();
    expect(row?.kind).toBe('lesson');
    await expect(
      env.DB.prepare('UPDATE lessons SET kind = ? WHERE id = ?').bind('race', id).run(),
    ).rejects.toThrow(/CHECK/);
    const schema = await env.DB.prepare(
      "SELECT value FROM app_meta WHERE key = 'schema_version'",
    ).first<{ value: string }>();
    expect(schema?.value).toBe('8');
  });

  it('a game needs a board size and a known kind', async () => {
    const cookie = await newPlayer();
    for (const body of [
      { size: 5, kind: 'duo' },
      { size: 20, kind: 'duo' },
      { size: 6, kind: 'race' },
    ]) {
      expect((await api('/api/progress/lessons', { body, cookie })).status).toBe(400);
    }
  });
});
