// SCRUM-335 (review RF-05): one home for the tap guards. Each screen keeps its own rule: the
// settle time after a screen change (SCREEN_SETTLE_MS), its own gap between lesson taps, and
// whether keyboard activation (click detail 0) passes or waits like a pointer tap. Making the
// rules the same is a product decision, not part of this refactor.

import { useEffect, useLayoutEffect, useRef } from 'react';

/** Taps within this time after a screen change are the rest of the tap that changed it. */
export const SCREEN_SETTLE_MS = 600;

/** The click event fields the guards read (React and DOM mouse events both have them). */
type Click = { detail: number; preventDefault: () => void };

/**
 * Double-tap guard for buttons that appear under the finger (a screen or dialog step changes):
 * cancels the click and returns true when it is the repeat click of a double tap
 * (`detail > 1`) or when `tooSoon` (e.g. a fresh tap right after a step change). Keyboard
 * activation (detail 0) and a deliberate single click pass.
 */
export function ignoreRepeatClick(event: Click, tooSoon = false): boolean {
  if (event.detail > 1 || tooSoon) {
    event.preventDefault();
    return true;
  }
  return false;
}

/** Gaps between accepted taps inside a lesson: take-away basket, Pexeso card, Word search letter. */
export const TAP_GAP_MS = { basket: 350, card: 300, letter: 500 } as const;

/**
 * True while less than `ms` (default SCREEN_SETTLE_MS) has passed since `since`, a
 * `performance.now()` time (`now` if the caller has read the clock already). `since` null = not
 * known yet: too soon.
 */
export function tooSoonAfter(
  since: number | null,
  { ms = SCREEN_SETTLE_MS, now }: { ms?: number; now?: number } = {},
): boolean {
  if (since === null) return true;
  return (now ?? performance.now()) - since < ms;
}

/**
 * When the calling screen appeared, for the guards above: a ref with the `performance.now()` of
 * its first effect after mounting, taken again whenever `resetKey` changes (e.g. a dialog step),
 * null before the first one. Read `.current` in the click handler. `layout`: take the time in a
 * layout effect (before paint) instead of a plain effect, as the screen did before.
 */
export function useAppearedAt({
  resetKey,
  layout = false,
}: { resetKey?: unknown; layout?: boolean } = {}) {
  const at = useRef<number | null>(null);
  // One of the two effects takes the time; `layout` is fixed per screen.
  useLayoutEffect(() => {
    if (layout) at.current = performance.now();
  }, [layout, resetKey]);
  useEffect(() => {
    if (!layout) at.current = performance.now();
  }, [layout, resetKey]);
  return at;
}

/**
 * Guard for a button that appeared under the finger at `since`: cancels the click and returns
 * true for the repeat click of a double tap (detail > 1) and for a tap in the settle time.
 * `keyboard`: 'pass' = keyboard activation (detail 0) is never too soon; 'wait' = it waits too.
 */
export function ignoreSettlingTap(
  event: Click,
  since: number | null,
  keyboard: 'pass' | 'wait',
): boolean {
  return ignoreRepeatClick(event, (keyboard === 'wait' || event.detail > 0) && tooSoonAfter(since));
}
