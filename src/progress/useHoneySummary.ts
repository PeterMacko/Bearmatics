import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '../motion';
import type { Streak } from './api';
import { isMilestone } from './honey/tier';
import type { LessonSave } from './SummaryPoints';
import { HONEY_PAUSE_MS, SUMMARY_FILL_DELAY_MS, WARM_UP_SHRINK_MS } from './timing';

/**
 * What honey moment a saved lesson brings (SCRUM-466/467/468): a warm-up of a frozen streak
 * (full screen, then the bar shrinks by its cost), a new milestone day (full-screen pour), a new
 * ordinary day (drops on the summary), or nothing (a second lesson the same day, a retry after
 * a lost answer, guests).
 */
export type HoneyMoment =
  | { kind: 'warm'; from: number; to: number; cost: number }
  | { kind: 'pour' | 'drops'; from: number; to: number; cost: 0 };

export function honeyMoment(save: LessonSave | null, streak: Streak | null): HoneyMoment | null {
  if (save?.state !== 'saved' || !streak) return null;
  // A warm-up adds no day, so it never meets drops or a milestone (rev 1).
  if (save.warmUp && save.warmUp.cost > 0)
    return { kind: 'warm', from: streak.streak, to: streak.streak, cost: save.warmUp.cost };
  const from = save.streakBefore;
  if (from === undefined || from >= streak.streak) return null;
  return { kind: isMilestone(streak.streak) ? 'pour' : 'drops', from, to: streak.streak, cost: 0 };
}

/**
 * wait: the points fill the bar (and the pause before a full screen); drops: the drops fall in
 * the summary's streak; full: the full screen is open; shrink: the bar drops by the warm-up's
 * cost; done: the final numbers.
 */
export type HoneyPhase = 'wait' | 'drops' | 'full' | 'shrink' | 'done';

/**
 * The summary's honey order (as Peter approved it in SCRUM-465): the points fill the bar first; then drops
 * right after the fill, or a full screen HONEY_PAUSE_MS after it (warm-up: then the bar shrinks
 * by the cost). Leaving the summary (`shown` false, or another lesson) cancels whatever has not
 * happened yet: no full screen over the next screen.
 */
export function useHoneySummary({
  lessonSave,
  streak,
  shown,
  fillDone,
  noFill,
}: {
  lessonSave: LessonSave | null;
  streak: Streak | null;
  shown: boolean;
  /** The points have filled the bar. */
  fillDone: boolean;
  /** No points fill the bar (a lesson without first-try answers). */
  noFill: boolean;
}) {
  // The moment is fixed when the lesson is saved (a later answer can change the streak); each
  // saved lesson is its own answer object.
  const [run, setRun] = useState<{ key: LessonSave; moment: HoneyMoment | null } | null>(null);
  const [phase, setPhase] = useState<HoneyPhase>('wait');
  const [shrunk, setShrunk] = useState(0);
  const runKey = lessonSave?.state === 'saved' ? lessonSave : null;
  const live = shown && runKey !== null;
  const current = live && run?.key === runKey ? run : null;
  if (live && run?.key !== runKey) {
    setRun({ key: runKey, moment: honeyMoment(lessonSave, streak) });
    setPhase('wait');
    setShrunk(0);
  } else if (!live && run !== null) {
    setRun(null);
  }
  const moment = current?.moment ?? null;
  const kind = moment?.kind ?? null;
  // After the fill: drops at once, a full screen HONEY_PAUSE_MS later. Nothing fills (no
  // points): counted from when the fill would have started.
  useEffect(() => {
    if (!kind || phase !== 'wait' || !fillDone) return;
    const delay = (noFill ? SUMMARY_FILL_DELAY_MS : 0) + (kind === 'drops' ? 0 : HONEY_PAUSE_MS);
    const timer = window.setTimeout(() => setPhase(kind === 'drops' ? 'drops' : 'full'), delay);
    return () => window.clearTimeout(timer);
  }, [kind, phase, fillDone, noFill]);
  // The warm-up's cost leaves the bar point by point (~WARM_UP_SHRINK_MS); reduced motion: at once.
  const cost = moment?.cost ?? 0;
  useEffect(() => {
    if (phase !== 'shrink') return;
    if (prefersReducedMotion() || cost <= 0) {
      const timer = window.setTimeout(() => setPhase('done'), 0);
      return () => window.clearTimeout(timer);
    }
    const step = Math.max(16, Math.round(WARM_UP_SHRINK_MS / cost));
    let gone = 0;
    const timer = window.setInterval(() => {
      gone += 1;
      setShrunk(gone);
      if (gone >= cost) {
        window.clearInterval(timer);
        setPhase('done');
      }
    }, step);
    return () => window.clearInterval(timer);
  }, [phase, cost]);
  const onDropsDone = () => setPhase((p) => (p === 'drops' ? 'done' : p));
  const onFullDone = () =>
    setPhase((p) => (p === 'full' ? (kind === 'warm' ? 'shrink' : 'done') : p));
  const active = moment ? phase : null;
  return {
    moment,
    phase: active,
    /** The full screen is up (the summary and bar under it are inert). */
    fullOpen: active === 'full',
    /**
     * The streak number the summary shows: the old one until the drops or the pour start (from
     * no streak: the new one at once, never 0 beside a streak, QA131-07).
     */
    shownDays: moment && moment.from > 0 && active === 'wait' ? moment.from : (streak?.streak ?? 0),
    /** The summary shows the frozen picture until the warm-up's full screen closed. */
    stillFrozen: kind === 'warm' && (active === 'wait' || active === 'full'),
    /** Points the warm-up's cost has taken off the bar so far (shrink phase). */
    shrunk,
    onDropsDone,
    onFullDone,
  };
}
