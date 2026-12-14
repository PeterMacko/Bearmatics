import { useEffect, useRef, useState } from 'react';
import type { LessonKindName } from '../../shared/lessonSizes';
import type { Account } from '../account/api';
import type { Offer } from './api';
import { staticFrame } from './animation';
import type { TopicGame } from '../menuTree';
import type { LessonPlace } from './lessonRecord';
import { multiplierFor, type Multiplier } from './multipliers';
import { playsAccountKey, playsToday } from './playCounts';
import { useLessonSave } from './useLessonSave';
import { useProgress } from './useProgress';
import { useOfferOpening, useSummaryAnimation, useWarmUp } from './useSummaryAnimation';

/**
 * Points, streak and the lesson's server record for signed-in players (SCRUM-117/118): the
 * lesson ID at Start, saving (and retrying) the finished lesson, the bar's points animation,
 * the new-badge chime and when the streak unlock offer opens. `finishedFirstTry` is the
 * finished lesson's first-try score, null while no lesson is finished.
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
   * badge chime and the unlock offer wait for the summary.
   */
  summaryShown?: boolean;
  playBadge: () => void;
}) {
  const { points, streak, showProgress, playDayNow } = useProgress(account);
  const [offer, setOffer] = useState<{ offer: Offer; points: number } | null>(null);
  const [offerOpen, setOfferOpen] = useState(false);
  const [warming, setWarming] = useState(false);
  // The streak number shown when the lesson started (the summary switches from it).
  const streakAtStart = useRef<number | null>(null);
  // When the summary of the finished lesson appeared (the points animation and chime wait).
  const summaryShownAt = useRef(0);
  const closeOffer = () => {
    setOfferOpen(false);
    setOffer(null);
  };
  const save = useLessonSave({
    account,
    accountKnown,
    finishedFirstTry,
    showProgress,
    playDayNow,
    closeOffer,
    onOffer: setOffer,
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
  useOfferOpening(offer, summaryShown ? lessonSave : null, setOfferOpen);
  /** SCRUM-202: the multiplier the next play of a level gets; null when signed out. */
  const nextMultiplier = (place: TopicGame): Multiplier | null => {
    if (!account) return null;
    const plays = playsToday(playsAccountKey(account), playDayNow(), place.topic, place.shown);
    return multiplierFor(place.topic, place.shown, plays + 1);
  };
  useWarmUp(warming, setWarming);
  // Before the first animation frame the bar still shows the old total (no flash of the new one).
  // After the lesson's animation the total can change again (streak unlock pays points):
  // then the bar shows the new total.
  const animating = animationRun !== null && points === animationRun.after;
  const shownFrame = animating
    ? (animated ?? staticFrame(animationRun.before))
    : points === null
      ? null
      : staticFrame(points);
  return {
    points,
    streak,
    showProgress,
    streakAtStart,
    offer,
    offerOpen,
    closeOffer,
    warming,
    setWarming,
    lessonSave,
    beginLesson,
    saveLesson,
    endLesson,
    newBadge,
    shownFrame,
    nextMultiplier,
  };
}
