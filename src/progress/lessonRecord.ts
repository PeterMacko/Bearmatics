// The running lesson's server record (no React): created at Start, its multiplier fixed when it
// finishes (SCRUM-202), and what the summary shows once it is saved.
import type { FinishReply } from '../../shared/api-types';
import type { LessonKindName } from '../../shared/lessonSizes';
import type { TopicGame } from '../menuTree';
import { lessonPoints, multiplierFor, type Multiplier } from './multipliers';
import { playsToday } from './playCounts';
import type { LessonSave } from './SummaryPoints';

/**
 * Where a lesson is played: topic and level as shown in its menu (SCRUM-202, SCRUM-403).
 * `bearPicks`: played in "Bear picks a game" (SCRUM-309, x1.5 on top of the table's multiplier).
 */
export type LessonPlace = TopicGame & { bearPicks?: boolean };

// The running lesson. Its server ID is requested at Start when the player is signed in; a
// lesson started before the account has loaded asks for it as soon as the account is known.
export type Lesson = {
  size: number;
  /** SCRUM-373: 'duo' = a 2-player Pexeso game (no place: x1, never a play of a level). */
  kind: LessonKindName;
  id: Promise<string | null>;
  saved: boolean;
  /** The account turned out to be signed out: nothing to save. */
  signedOut: boolean;
  /** A finish request was sent and its answer was lost, so "already counted" is expected. */
  retried: boolean;
  earned: number;
  place: LessonPlace | null;
  /** SCRUM-202: fixed when the lesson finishes (from today's plays before it); null before. */
  multiplier: Multiplier | null;
  /**
   * The Slovak day the multiplier was looked up for, fixed with it. The play is counted under
   * this same day, even when the save answer moves the server's day on (QA204-01).
   */
  day: string | null;
  /** First-try answers (capped at the size) the multiplier applies to. */
  firstTry: number;
  /** This lesson was counted as today's play (once, also when a save is retried). */
  counted: boolean;
};

/** A lesson at Start: no ID yet (the caller asks the server for one), nothing earned. */
export function newLesson(
  size: number,
  place: LessonPlace | null,
  kind: LessonKindName = 'lesson',
): Lesson {
  return {
    size,
    kind,
    id: Promise.resolve(null),
    saved: false,
    signedOut: false,
    retried: false,
    earned: 0,
    place,
    multiplier: null,
    day: null,
    firstTry: 0,
    counted: false,
  };
}

/**
 * Fixes the finished lesson's day, first-try score, multiplier and points (on `lesson` itself),
 * from the plays saved before this one on `day`. Signed out (`playsKey` null) or no place: x1.
 */
export function fixMultiplier(
  lesson: Lesson,
  firstTry: number,
  playsKey: string | null,
  day: string,
) {
  lesson.day = day;
  lesson.firstTry = Math.min(firstTry, lesson.size);
  lesson.multiplier =
    lesson.place && playsKey
      ? multiplierFor(
          lesson.place.topic,
          lesson.place.shown,
          playsToday(playsKey, day, lesson.place.topic, lesson.place.shown) + 1,
        )
      : 1;
  lesson.earned = lessonPoints(lesson.firstTry, lesson.multiplier, !!lesson.place?.bearPicks);
}

/**
 * What the summary shows for a saved lesson. A retry after a lost answer finds the lesson
 * already counted (`added` 0): then it shows what the lesson gave.
 */
export function savedView(result: FinishReply, lesson: Lesson): LessonSave {
  const added = result.added === 0 && lesson.retried ? lesson.earned : result.added;
  // SCRUM-467: a warm-up paid its cost after the lesson's points were added: the bar fills from
  // the total before the lesson by `added`, then drops by the cost to the final total.
  const paid = result.warmUp?.cost ?? 0;
  return {
    state: 'saved',
    added,
    before: result.points + paid - added,
    after: result.points + paid,
    firstTry: lesson.firstTry,
    multiplier: lesson.multiplier ?? 1,
    ...(lesson.place?.bearPicks && { bearPicks: true }),
    ...(result.warmUp && { warmUp: result.warmUp }),
    ...(typeof result.streakBefore === 'number' && { streakBefore: result.streakBefore }),
  };
}
