import { useEffect, useRef, useState } from 'react';
import { DUO_POINTS, type LessonKindName } from '../../shared/lessonSizes';
import type { Account } from '../account/api';
import { finishLesson, startLesson, type Offer, type Progress } from './api';
import { fixMultiplier, newLesson, savedView, type Lesson, type LessonPlace } from './lessonRecord';
import { addPlay, playsAccountKey } from './playCounts';
import type { LessonSave } from './SummaryPoints';

/** The server record's ID (SCRUM-373: a 2-player game says its kind; lessons as before). */
const startRecord = (lesson: Lesson) =>
  lesson.kind === 'duo' ? startLesson(lesson.size, 'duo') : startLesson(lesson.size);

/**
 * The lesson's server record (SCRUM-117/202): the lesson ID at Start (or as soon as the account
 * is known), saving the finished lesson once (and retrying it), counting today's play. The
 * summary's state is `lessonSave`; the unlock offer of the answer goes to `onOffer`.
 */
export function useLessonSave({
  account,
  accountKnown,
  finishedFirstTry,
  showProgress,
  playDayNow,
  closeOffer,
  onOffer,
  onFinished,
}: {
  account: Account | null;
  accountKnown: boolean;
  finishedFirstTry: number | null;
  showProgress: (progress: Progress) => void;
  playDayNow: () => string;
  closeOffer: () => void;
  onOffer: (offer: { offer: Offer; points: number }) => void;
  /** A lesson finished (before its save starts): the summary appears now. */
  onFinished: () => void;
}) {
  // Bumped when a play is counted, so the level menus show the next play's sign again.
  const [, setPlaysCounted] = useState(0);
  const lesson = useRef<Lesson | null>(null);
  const waitingStart = useRef<((id: string | null) => void) | null>(null);
  const [lessonSave, setLessonSave] = useState<LessonSave | null>(null);
  const beginLesson = (
    lessonSize: number,
    place: LessonPlace | null = null,
    kind: LessonKindName = 'lesson',
  ) => {
    setLessonSave(null);
    closeOffer();
    waitingStart.current = null;
    const fresh = newLesson(lessonSize, place, kind);
    if (account) fresh.id = startRecord(fresh).catch(() => null);
    else if (!accountKnown)
      fresh.id = new Promise((resolve) => {
        waitingStart.current = resolve;
      });
    else fresh.signedOut = true;
    lesson.current = fresh;
  };
  useEffect(() => {
    const resolve = waitingStart.current;
    const current = lesson.current;
    if (!accountKnown || !resolve || !current) return;
    waitingStart.current = null;
    if (account) startRecord(current).then(resolve, () => resolve(null));
    else {
      current.signedOut = true;
      resolve(null);
    }
  }, [accountKnown, account]);

  /** Saved: today's play of this level (a failed save is not a play; counted once). */
  const countPlay = (current: Lesson, playsKey: string | null) => {
    // Counted under the day its multiplier came from (not the day this answer reports).
    if (current.counted || !current.place || !playsKey || !current.day) return;
    current.counted = true;
    addPlay(playsKey, current.day, current.place.topic, current.place.shown);
    setPlaysCounted((n) => n + 1);
  };
  const saveLesson = async (firstTry: number) => {
    const current = lesson.current;
    if (!current || current.signedOut) return;
    const playsKey = account ? playsAccountKey(account) : null;
    // Fixed now, from the plays saved before this one; a retried save keeps it, and the play
    // is later counted under this same day.
    if (current.multiplier === null) fixMultiplier(current, firstTry, playsKey, playDayNow());
    setLessonSave({ state: 'saving' });
    let sent = false;
    try {
      let id = await current.id;
      if (current.signedOut) {
        if (lesson.current === current) setLessonSave(null);
        return;
      }
      if (!id) {
        id = await startRecord(current);
        current.id = Promise.resolve(id);
      }
      sent = true;
      const result =
        current.kind === 'duo'
          ? await finishLesson(id, current.size, current.earned, 'duo')
          : await finishLesson(id, current.size, current.earned);
      // The bar always gets the saved total, also when the child has already left the summary.
      showProgress(result);
      countPlay(current, playsKey);
      if (lesson.current !== current) return;
      // The unlock offer comes after the summary scene (after the points animation).
      if (result.offer) onOffer({ offer: result.offer, points: result.points });
      setLessonSave(savedView(result, current));
    } catch {
      if (sent) current.retried = true;
      if (lesson.current === current) setLessonSave({ state: 'failed' });
    }
  };
  useEffect(() => {
    // Once per finished lesson (including its review round); leaving early saves nothing.
    const current = lesson.current;
    if (finishedFirstTry === null || !current || current.saved) return;
    current.saved = true;
    // SCRUM-449: a game with friends that gave this player nothing (a race this seat left) is
    // not saved: the server's least for a 'duo' game is the loser's point.
    if (current.kind === 'duo' && finishedFirstTry < DUO_POINTS.loss) return;
    onFinished();
    void saveLesson(finishedFirstTry);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- runs when a lesson finishes
  }, [finishedFirstTry]);
  /** Leaving the lesson or its summary: nothing more is saved or offered for it. */
  const endLesson = () => {
    lesson.current = null;
    closeOffer();
    waitingStart.current = null;
    setLessonSave(null);
  };
  return { lessonSave, beginLesson, saveLesson, endLesson };
}
