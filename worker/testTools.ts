// SCRUM-467 (AC13): preview-only test tools. POST /api/test/streak sets the signed-in player's
// streak, missed days and (optionally) points, so Peter and QA can see every honey tier, a frozen
// streak, its warm-up and the milestones. The route exists only when the Worker var
// STREAK_TEST_TOOLS is '1' (wrangler.jsonc previews.vars and the local test server); on the live
// app it answers like any unknown route (404). GET tells the app that the setter is there.
import type { TestStreakBody } from '../shared/api-types';
import { dayStartUtc, slovakDay } from '../shared/slovakDay';
import { notSignedIn, Renewed, type AccountEnv, type SessionHandler } from './accounts';
import { BadRequest, json, readJson } from './http';
import { progressBody, readRow } from './progress';
import { DAY_MS, now } from './time';

export interface TestToolsEnv extends AccountEnv {
  /** '1' turns the test tools on (previews and local tests only, never live). */
  STREAK_TEST_TOOLS?: string;
}

export const testToolsOn = (env: TestToolsEnv) => env.STREAK_TEST_TOOLS === '1';

/**
 * SCRUM-466 (AC13): GET /api/test/streak answers 200 {ok: true} when the setter exists, so the
 * app shows its small test form only on previews (live: 404, no form).
 */
export const testStreakProbe = () => json({ ok: true });

const FIELDS: (keyof TestStreakBody)[] = ['streak', 'missed', 'playedToday', 'points'];

function wholeNumber(body: Record<string, unknown>, field: string, max: number): number {
  const value = body[field];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max)
    throw new BadRequest('invalid', field);
  return value;
}

/** The day `days` days before `day` ('YYYY-MM-DD'). */
const daysBefore = (day: string, days: number) =>
  new Date(dayStartUtc(day) - days * DAY_MS).toISOString().slice(0, 10);

/**
 * {streak: 0..999, missed: 0..30, playedToday?: boolean, points?: 0..100000}. The last played
 * day becomes today with playedToday, otherwise today - missed - 1 (missed 0 = played yesterday).
 * Points stay as they are when not sent. Answers the new progress.
 */
export const setTestStreak: SessionHandler = async (request, env, session) => {
  const body = await readJson(request);
  const extra = Object.keys(body).find((key) => !FIELDS.includes(key as keyof TestStreakBody));
  if (extra !== undefined) throw new BadRequest('invalid', extra);
  const streak = wholeNumber(body, 'streak', 999);
  const missed = wholeNumber(body, 'missed', 30);
  if (body.playedToday !== undefined && typeof body.playedToday !== 'boolean')
    throw new BadRequest('invalid', 'playedToday');
  const points = body.points === undefined ? null : wholeNumber(body, 'points', 100_000);
  const today = slovakDay(now());
  const lastDay = body.playedToday ? today : daysBefore(today, missed + 1);
  const accountId = session.account.id;
  const written = await env.DB.prepare(
    `INSERT INTO progress (account_id, points, streak, last_day, offer_day)
     SELECT ?, COALESCE(?, 0), ?, ?, NULL WHERE EXISTS (SELECT 1 FROM accounts WHERE id = ?)
     ON CONFLICT (account_id) DO UPDATE SET points = COALESCE(?, points),
       streak = excluded.streak, last_day = excluded.last_day, offer_day = NULL`,
  )
    .bind(accountId, points, streak, lastDay, accountId, points)
    .run();
  if (!written.meta.changes) return notSignedIn();
  return new Renewed(progressBody(await readRow(env, accountId), today));
};
