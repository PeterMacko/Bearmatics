// SCRUM-467 (AC13): the preview-only streak setter against a real local D1.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { slovakDay } from '../shared/slovakDay';
import { SESSION_COOKIE } from './accounts';
import { type Env } from './api';
import { apiCaller, read } from './testApi';
import { freshDb } from './testDb';

let db: Awaited<ReturnType<typeof freshDb>>;
let tools: Env;
let live: Env;

beforeAll(async () => {
  db = await freshDb();
  tools = { DB: db.DB, STREAK_TEST_TOOLS: '1' };
  live = { DB: db.DB };
}, 60_000);
afterAll(() => db?.dispose());

const api = apiCaller(() => tools);
const liveApi = apiCaller(() => live);

let users = 0;
async function newPlayer(): Promise<string> {
  users++;
  const response = await api('/api/auth/signup', {
    body: {
      username: `tester${users}x`,
      key: 'cd'.repeat(32),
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

const setStreak = (cookie: string, body: unknown) => api('/api/test/streak', { body, cookie });
const progress = async (cookie: string) => read(await api('/api/progress', { cookie }));
const lastDay = async (cookie: string) => {
  void cookie;
  const row = await db.DB.prepare(
    `SELECT p.last_day AS day FROM progress p JOIN accounts a ON a.id = p.account_id
     WHERE a.username = ?`,
  )
    .bind(`tester${users}x`)
    .first<{ day: string }>();
  return row?.day;
};
const daysAgo = (n: number) => slovakDay(Date.now() - n * 86_400_000);
async function play(cookie: string, points = 5) {
  const started = await api('/api/progress/lessons', { body: { size: 5 }, cookie });
  const { lessonId } = await read(started);
  return read(
    await api('/api/progress/lessons/finish', { body: { lessonId, size: 5, points }, cookie }),
  );
}

describe('streak setter (SCRUM-467 AC13)', () => {
  it('does not exist without STREAK_TEST_TOOLS=1 (answers exactly like an unknown route)', async () => {
    const cookie = await newPlayer();
    const unknown = await liveApi('/api/nope', { body: { streak: 1, missed: 0 }, cookie });
    for (const env of [
      live,
      { DB: db.DB, STREAK_TEST_TOOLS: '0' },
      { DB: db.DB, STREAK_TEST_TOOLS: 'true' },
    ]) {
      const call = apiCaller(() => env);
      for (const method of ['POST', 'GET']) {
        const response = await call('/api/test/streak', {
          method,
          body: method === 'POST' ? { streak: 5, missed: 0 } : undefined,
          cookie,
        });
        expect(response.status).toBe(404);
        expect(await read(response)).toEqual(await read(unknown.clone()));
      }
    }
    expect(await progress(cookie)).toMatchObject({ streak: 0, points: 0 });
  });

  it('needs a signed-in player and our Origin; GET only says it is there', async () => {
    expect((await api('/api/test/streak', { body: { streak: 5, missed: 0 } })).status).toBe(401);
    const cookie = await newPlayer();
    const foreign = await api('/api/test/streak', {
      body: { streak: 5, missed: 0 },
      cookie,
      origin: 'https://evil.test',
    });
    expect(foreign.status).toBe(403);
    expect(
      (await api('/api/test/streak', { body: { streak: 5, missed: 0 }, cookie, origin: null }))
        .status,
    ).toBe(403);
    // SCRUM-466: GET answers {ok: true} (signed in or not) and changes nothing; the app shows
    // its test form only then.
    for (const who of [cookie, undefined]) {
      const get = await api('/api/test/streak', { cookie: who });
      expect(get.status).toBe(200);
      expect(await read(get)).toEqual({ ok: true });
    }
    const put = await api('/api/test/streak', { method: 'PUT', body: {}, cookie });
    expect(put.status).toBe(405);
    expect(put.headers.get('allow')).toBe('GET, POST, HEAD');
    expect(await progress(cookie)).toMatchObject({ streak: 0 });
  });

  it('refuses out-of-range, non-integer, missing and extra fields (400, nothing changes)', async () => {
    const cookie = await newPlayer();
    const bad: [unknown, string][] = [
      [{ streak: -1, missed: 0 }, 'streak'],
      [{ streak: 1000, missed: 0 }, 'streak'],
      [{ streak: 2.5, missed: 0 }, 'streak'],
      [{ streak: '5', missed: 0 }, 'streak'],
      [{ missed: 0 }, 'streak'],
      [{ streak: 5, missed: 31 }, 'missed'],
      [{ streak: 5, missed: -1 }, 'missed'],
      [{ streak: 5, missed: 1.5 }, 'missed'],
      [{ streak: 5 }, 'missed'],
      [{ streak: 5, missed: 0, points: 100_001 }, 'points'],
      [{ streak: 5, missed: 0, points: -1 }, 'points'],
      [{ streak: 5, missed: 0, points: 10.5 }, 'points'],
      [{ streak: 5, missed: 0, points: null }, 'points'],
      [{ streak: 5, missed: 0, playedToday: 'yes' }, 'playedToday'],
      [{ streak: 5, missed: 0, lastDay: '2026-01-01' }, 'lastDay'],
      [{ streak: 5, missed: 0, frozen: true }, 'frozen'],
    ];
    for (const [body, field] of bad) {
      const response = await setStreak(cookie, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await read(response)).toEqual({ error: 'invalid', field });
    }
    expect((await setStreak(cookie, [5, 0])).status).toBe(400);
    expect(await progress(cookie)).toMatchObject({ streak: 0, points: 0 });
  });

  it('sets the streak and the last day: missed days, played yesterday or today; points optional', async () => {
    const cookie = await newPlayer();
    // No progress row yet: created.
    const reply = await setStreak(cookie, { streak: 10, missed: 0 });
    expect(reply.status).toBe(200);
    expect(reply.headers.get('set-cookie')).toContain(SESSION_COOKIE);
    // Played yesterday: the streak goes on (not frozen, not yet today), even with 0 points.
    expect(await read(reply)).toEqual({
      points: 0,
      streak: 10,
      frozen: false,
      today: false,
      day: slovakDay(Date.now()),
    });
    expect(await lastDay(cookie)).toBe(daysAgo(1));
    expect(
      await read(await setStreak(cookie, { streak: 10, missed: 2, points: 500 })),
    ).toMatchObject({ points: 500, streak: 10, frozen: true, today: false });
    expect(await lastDay(cookie)).toBe(daysAgo(3));
    // Points not sent: kept.
    expect(
      await read(await setStreak(cookie, { streak: 120, missed: 5, playedToday: true })),
    ).toMatchObject({ points: 500, streak: 120, frozen: false, today: true });
    expect(await lastDay(cookie)).toBe(slovakDay(Date.now()));
    // 8 missed days: lost (shown as no streak).
    expect(await read(await setStreak(cookie, { streak: 30, missed: 8 }))).toMatchObject({
      streak: 0,
      frozen: false,
    });
    expect(await read(await setStreak(cookie, { streak: 0, missed: 0, points: 0 }))).toMatchObject({
      points: 0,
      streak: 0,
    });
  });

  it('the next finished lesson follows the normal rules: warm-up, +1, restart', async () => {
    const cookie = await newPlayer();
    // Streak 10, 3 missed days, 500 points -> the lesson (+5) pays min(30, 50) = 30, stays 10.
    await setStreak(cookie, { streak: 10, missed: 3, points: 500 });
    expect(await play(cookie)).toMatchObject({
      points: 475,
      added: 5,
      streak: 10,
      today: true,
      warmUp: { cost: 30, missed: 3 },
      streakBefore: 10,
    });
    // Played yesterday -> +1 (a milestone day: 13 -> 14).
    await setStreak(cookie, { streak: 13, missed: 0 });
    expect(await play(cookie)).toMatchObject({ streak: 14, warmUp: null, streakBefore: 13 });
    // Played today -> no change.
    await setStreak(cookie, { streak: 29, missed: 0, playedToday: true });
    expect(await play(cookie)).toMatchObject({ streak: 29, warmUp: null, streakBefore: 29 });
    // 8 missed days -> starts again at 1.
    await setStreak(cookie, { streak: 50, missed: 8 });
    expect(await play(cookie)).toMatchObject({ streak: 1, warmUp: null, streakBefore: 0 });
  });
});
