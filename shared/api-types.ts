// Shapes of /api answers, used by the server that sends them and the app that reads them.
// Types only: nothing here ends up in either build.
import type { BearLook } from './bearLook';

export type { BearLook };

/** What the browser may see about the signed-in account. */
export type Account = {
  kind: 'password' | 'google';
  username: string | null;
  nickname: string;
  /** SCRUM-249: the bear's five parts. */
  look: BearLook;
  email: string | null;
  /** SCRUM-148: shown on the leaderboard (on by default). */
  leaderboard: boolean;
};

/** SCRUM-467: a frozen streak warmed up by a finished lesson: the points paid and the missed days. */
export type WarmUp = { cost: number; missed: number };

/** today: a lesson already counted for the streak today (lit flame). */
export type Streak = { streak: number; frozen: boolean; today: boolean };
/** day: the server's Slovak day 'YYYY-MM-DD' (SCRUM-202; missing from older servers). */
export type Progress = { points: number; day?: string } & Streak;
/**
 * The answer to a finished lesson: the new progress (points after any warm-up payment), the
 * lesson's points (`added`, the payment not subtracted), the warm-up of a frozen streak (or null)
 * and the streak the app showed before this lesson (`streakBefore`: 0 when there was none).
 */
export type FinishReply = Progress & {
  added: number;
  warmUp: WarmUp | null;
  streakBefore: number;
};

/**
 * SCRUM-467 (AC13): body of the preview-only POST /api/test/streak (answers Progress). The last
 * played day becomes today with playedToday, else today - missed - 1; points stay when omitted.
 */
export type TestStreakBody = {
  streak: number;
  missed: number;
  playedToday?: boolean;
  points?: number;
};

/** SCRUM-148: leaderboard rows (only nickname, bear look, streak and points of other players). */
export type LeaderboardRow = {
  place: number;
  nickname: string;
  look: BearLook;
  points: number;
  streak: number;
  frozen: boolean;
  me: boolean;
};

/** `gapBefore` = index in `rows` where a gap is shown, or null. */
export type Leaderboard = { rows: LeaderboardRow[]; gapBefore: number | null };
