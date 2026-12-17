import { useEffect, useRef, useState, type RefObject } from 'react';
import { usePointsAnimation } from './animation';
import type { LessonSave } from './SummaryPoints';
import { FANFARE_MS, SUMMARY_FILL_DELAY_MS } from './timing';

/**
 * Summary animation: the points fill the bar (top bar and summary) once per saved lesson, and a
 * new badge chimes (never over the completion fanfare). `shownAt` = when the summary appeared.
 */
export function useSummaryAnimation(
  lessonSave: LessonSave | null,
  shownAt: RefObject<number>,
  playBadge: () => void,
  /** The summary is on screen: the fill starts only then (the bar holds `before` until then). */
  shown = true,
) {
  const chimeTimer = useRef(0);
  const [newBadge, setNewBadge] = useState(0);
  const animationRun =
    lessonSave?.state === 'saved' && lessonSave.added > 0
      ? {
          key: `${lessonSave.before}:${lessonSave.after}:${shownAt.current}`,
          before: lessonSave.before,
          after: lessonSave.after,
          delay: SUMMARY_FILL_DELAY_MS,
        }
      : null;
  const animated = usePointsAnimation(shown ? animationRun : null, (badge) => {
    setNewBadge(badge);
    // The chime never cuts the completion fanfare (about 2 s after the summary appears).
    window.clearTimeout(chimeTimer.current);
    const wait = shownAt.current + FANFARE_MS - Date.now();
    if (wait > 0) chimeTimer.current = window.setTimeout(playBadge, wait);
    else playBadge();
  });
  useEffect(() => {
    if (lessonSave?.state !== 'saved') {
      // Moved as it was from useLessonPoints (the linter checks this rule in small hooks only).
      // oxlint-disable-next-line react/set-state-in-effect -- same timing as before the split
      setNewBadge(0);
      window.clearTimeout(chimeTimer.current);
    }
  }, [lessonSave]);
  useEffect(() => () => window.clearTimeout(chimeTimer.current), []);
  return { newBadge, animationRun, animated };
}
