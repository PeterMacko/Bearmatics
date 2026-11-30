// Browser side of the points and streak API (SCRUM-117/118). Only for signed-in players.
import type { FinishReply, Leaderboard, Progress } from '../../shared/api-types';
import type { LessonKindName } from '../../shared/lessonSizes';
import { call } from '../account/api';

export type { LeaderboardRow, Offer, Progress, Streak } from '../../shared/api-types';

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
/** Answer today's unlock offer; `cost` is the price the child agreed to. */
export const answerStreak = (unlock: boolean, cost: number) =>
  call<Progress>('/api/progress/streak', 'POST', { unlock, cost });

/** SCRUM-148: leaderboard rows (only nickname, bear look, streak and points of other players). */
export const loadLeaderboard = () => call<Leaderboard>('/api/leaderboard');
