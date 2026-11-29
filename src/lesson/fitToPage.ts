import { useLayoutEffect, useRef } from 'react';
import { LAYOUT } from '../layoutSelectors';
import { watchResize } from '../watchResize';

/** Room the fit hooks keep below a lesson's last part, in px (exported for the tests only). */
export const PAGE_MARGIN = 8;
/** Less overflow than this is rounding, not overflow. */
const TOLERANCE = 0.5;

/** True inside the compact (phone) lesson layout. */
export const inCompactLesson = (el: Element) => el.closest(LAYOUT.compactPractice) !== null;

/**
 * How far the page runs past the bottom of the layout viewport: the page's own scroll height,
 * or the lowest of `parts` plus `margin` (page coordinates, so a scrolled page with very large
 * text is measured right), whichever is more; 0 when it fits.
 */
export function pageOverflow(parts: Iterable<Element>, margin = PAGE_MARGIN): number {
  // clientHeight is the layout viewport; innerHeight can grow while mobile browsers zoom out.
  const viewport = document.documentElement.clientHeight || window.innerHeight;
  const bottoms = Array.from(parts).map(
    (part) => part.getBoundingClientRect().bottom + window.scrollY,
  );
  return Math.max(
    document.documentElement.scrollHeight - viewport,
    Math.max(...bottoms) + margin - viewport,
    0,
  );
}

type Shrink = {
  /** The size set last (the largest that fits the width). */
  size: number;
  /** Never smaller than this. */
  floor: number;
  /** How many times it measures again at most. */
  passes: number;
  /** How many px the page shrinks per px of size (e.g. 4 rows of cells: 4). */
  perPixel: number;
  /** Sets a size (a custom property on the lesson section). */
  set: (size: number) => void;
  /** The parts whose bottoms must fit, measured on every pass. */
  parts: () => Iterable<Element>;
};

/**
 * The fit hooks' shrink loop: while the page overflows, make the size smaller by the overflow
 * divided by `perPixel` (never below `floor`), at most `passes` times, and stop as soon as it
 * fits or the size no longer changes. Returns the last size.
 */
export function shrinkToFit({ size, floor, passes, perPixel, set, parts }: Shrink): number {
  for (let i = 0; i < passes; i++) {
    const overflow = pageOverflow(parts());
    if (overflow < TOLERANCE) break;
    const next = Math.max(floor, Math.floor(size - overflow / perPixel));
    if (next === size) break;
    size = next;
    set(size);
  }
  return size;
}

/**
 * The fit hooks' scaffold: calls `fit(section)` in a layout effect when a key changes, and again
 * on the frame after the last resize of the window or the section's parent (and when web fonts
 * finish loading). Returns the ref for the lesson section.
 */
export function useSectionFit(fit: (section: HTMLElement) => void, keys: readonly unknown[]) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const section = ref.current;
    if (!section || typeof window === 'undefined') return;
    const refit = () => fit(section);
    refit();
    return watchResize(refit, [section.parentElement], { frame: 'last', fonts: true });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- refit when the caller's keys change
  }, keys);
  return ref;
}
