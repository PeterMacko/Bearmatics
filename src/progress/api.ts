// Browser side of the points and streak API (SCRUM-117/118). Only for signed-in players.
import type { FinishReply, Leaderboard, Progress, TestStreakBody } from '../../shared/api-types';
import type { LessonKindName } from '../../shared/lessonSizes';
import { call } from '../account/api';

export type { FinishReply, LeaderboardRow, Progress, Streak, WarmUp } from '../../shared/api-types';

export const loadProgress = () => call<Progress>('/api/progress');
/** SCRUM-373: `kind` 'duo' for a 2-player Pexeso game (sent only then; lessons as before). */
export const startLesson = (size: number, kind: LessonKindName = 'lesson') =>
  call<{ lessonId: string }>('/api/progress/lessons', 'POST', {
    size,
    ...(kind === 'duo' && { kind }),
  }).then((r) => r.lessonId);
export const finishLesson = (
  lessonId: string,
  size: number,
  points: number,
  kind: LessonKindName = 'lesson',
) =>
  call<FinishReply>('/api/progress/lessons/finish', 'POST', {
    lessonId,
    size,
    ...(kind === 'duo' && { kind }),
    points,
  });

/**
 * SCRUM-467 (AC13): preview-only streak setter for Peter and QA (the server answers 404 on the
 * live app). Its small form is in the streak window on previews (SCRUM-466).
 */
export const setTestStreak = (body: TestStreakBody) =>
  call<Progress>('/api/test/streak', 'POST', body);
/** SCRUM-466 (AC13): is the setter there (previews)? Live answers 404: false, so no test form. */
export const testStreakAvailable = () =>
  call<{ ok?: boolean }>('/api/test/streak').then(
    (reply) => reply.ok === true,
    () => false,
  );

/** SCRUM-148: leaderboard rows (only nickname, bear look, streak and points of other players). */
export const loadLeaderboard = () => call<Leaderboard>('/api/leaderboard');
