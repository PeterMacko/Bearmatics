// Focus and scroll on a screen change (moved from App, SCRUM-381): the new screen starts at the
// top, so the bar is in view, and focus moves to its heading. Not on first load: a screen opened
// from an address (also a Games for two one, SCRUM-381) keeps focus where the browser put it.
import { useEffect, useRef, type RefObject } from 'react';

export type ScreenFocus = Readonly<{
  /** Whether the next screen change moves focus to the new heading (set on every tap). */
  focusNext: (on: boolean) => void;
  /** The Games for two screen shown from the opened address: no focus on load. */
  quietDuo: () => void;
}>;

export function useScreenFocus(
  headingRef: RefObject<HTMLElement | null>,
  /** Anything that changes with the screen (course, account screen, lesson, Bear picks). */
  screen: readonly unknown[],
  /** The duo screens: changes on every one of them, and which one. */
  duo: { shownAt: number; kind: string | undefined },
): ScreenFocus {
  const next = useRef(false);
  const quiet = useRef(false);
  // After navigation (not on first load), also after leaving a lesson (QA139-01/02).
  useEffect(() => {
    if (!next.current) return;
    next.current = false;
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the screen's parts, spread
  }, screen);
  // The duo screens are screens too: each change starts at the top with focus on its heading
  // (the board's own focus is useDuoLesson's; leaving the game list shows the home screen).
  const { shownAt, kind } = duo;
  useEffect(() => {
    if (!shownAt || kind === 'game') return;
    if (quiet.current) {
      quiet.current = false;
      return;
    }
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [shownAt, kind, headingRef]);
  return {
    focusNext: (on) => {
      next.current = on;
    },
    quietDuo: () => {
      quiet.current = true;
    },
  };
}
