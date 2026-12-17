import { useEffect, useRef } from 'react';
import type { LessonKindName } from '../../shared/lessonSizes';
import type { Account } from '../account/api';
import { staticFrame } from './animation';
import type { TopicGame } from '../menuTree';
import type { LessonPlace } from './lessonRecord';
import { multiplierFor, type Multiplier } from './multipliers';
import { playsAccountKey, playsToday } from './playCounts';
import { useLessonSave } from './useLessonSave';
import { useProgress } from './useProgress';
import { useHoneySummary } from './useHoneySummary';
import { useSummaryAnimation } from './useSummaryAnimation';

/**
 * Points, streak and the lesson's server record for signed-in players (SCRUM-117/118): the
 * lesson ID at Start, saving (and retrying) the finished lesson, the bar's points animation,
 * the new-badge chime. SCRUM-467: a frozen streak warms up by itself (no offer window); the bar
 * fills by the lesson's points and then shows the total after the warm-up's payment.
 * `finishedFirstTry` is the finished lesson's first-try score, null while no lesson is finished.
 */
export function useLessonPoints({
  account,
  accountKnown,
  finishedFirstTry,
  summaryShown = finishedFirstTry !== null,
  playBadge,
}: {
  account: Account | null;
  accountKnown: boolean;
  finishedFirstTry: number | null;
  /**
   * The summary is on screen (default: as soon as the lesson is finished). SCRUM-417 review M1:
   * Number trail saves at solve time and shows its summary 1.6 s later; the points fill, the
   * badge chime wait for the summary.
   */
  summaryShown?: boolean;
  playBadge: () => void;
}) {
  const { points, streak, showProgress, playDayNow } = useProgress(account);
  // The streak number shown when the lesson started (the summary switches from it).
  const streakAtStart = useRef<number | null>(null);
  // When the summary of the finished lesson appeared (the points animation and chime wait).
  const summaryShownAt = useRef(0);
  const save = useLessonSave({
    account,
    accountKnown,
    finishedFirstTry,
    showProgress,
    playDayNow,
    onFinished: () => {
      summaryShownAt.current = Date.now();
    },
  });
  const { lessonSave, saveLesson, endLesson } = save;
  const beginLesson = (
    lessonSize: number,
    place: LessonPlace | null = null,
    kind: LessonKindName = 'lesson',
  ) => {
    streakAtStart.current = streak ? streak.streak : null;
    save.beginLesson(lessonSize, place, kind);
  };
  useEffect(() => {
    if (summaryShown) summaryShownAt.current = Date.now();
  }, [summaryShown]);
  const { newBadge, animationRun, animated } = useSummaryAnimation(
    lessonSave,
    summaryShownAt,
    playBadge,
    summaryShown,
  );
  /** SCRUM-202: the multiplier the next play of a level gets; null when signed out. */
  const nextMultiplier = (place: TopicGame): Multiplier | null => {
    if (!account) return null;
    const plays = playsToday(playsAccountKey(account), playDayNow(), place.topic, place.shown);
    return multiplierFor(place.topic, place.shown, plays + 1);
  };
  // Before the first animation frame the bar still shows the old total (no flash of the new one).
  // SCRUM-467: a warm-up paid its cost after the lesson's points: the bar fills to `after`, stays
  // there while the warm-up's full screen plays, then drops point by point to after - cost.
  // After the lesson's animation the total can change again (another device): then the new total.
  const paid = lessonSave?.state === 'saved' ? (lessonSave.warmUp?.cost ?? 0) : 0;
  const fillDone =
    animationRun !== null && animated !== null && animated.points === animationRun.after;
  const honey = useHoneySummary({
    lessonSave,
    streak,
    shown: summaryShown,
    fillDone: fillDone || animationRun === null,
    noFill: animationRun === null,
  });
  const ours = animationRun !== null && points === animationRun.after - paid;
  const shownFrame =
    ours && honey.phase === 'shrink'
      ? staticFrame(animationRun.after - honey.shrunk)
      : ours && (paid === 0 || (honey.phase !== null && honey.phase !== 'done'))
        ? (animated ?? staticFrame(animationRun.before))
        : points === null
          ? null
          : staticFrame(points);
  return {
    points,
    streak,
    showProgress,
    streakAtStart,
    lessonSave,
    beginLesson,
    saveLesson,
    endLesson,
    newBadge,
    shownFrame,
    nextMultiplier,
    honey,
  };
}
