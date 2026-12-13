import { inCompactLesson, shrinkToFit, useSectionFit } from '../lesson/fitToPage';
import { TRAIL_GAP } from './trailBoard';

/** Squares are never smaller than this (AC5: 48 px, also 6×6 on a 320 px phone). */
export const MIN_SQUARE = 48;
/** Largest square: phones (compact lessons) and larger windows (as the Honey hunt board). */
export const MAX_SQUARE = { compact: 76, wide: 96 } as const;

/**
 * Sizes the Number trail board (`--cell` on the lesson section) to the room the screen has: the
 * largest square that fits the stage's width, then shrink by however much the page overflows
 * (the board is `size` squares high), never below MIN_SQUARE (then the page may scroll, e.g. very
 * large text). Same approach as useBoardFit (Honey hunt).
 */
export default function useTrailFit(size: number, ...keys: unknown[]) {
  return useSectionFit(
    (section) => {
      const stage = section.querySelector<HTMLElement>('.trail-stage');
      const play = section.querySelector<HTMLElement>('.trail-play');
      if (!stage || !play) return;
      const max = inCompactLesson(section) ? MAX_SQUARE.compact : MAX_SQUARE.wide;
      const set = (cell: number) => section.style.setProperty('--cell', `${cell}px`);
      set(MIN_SQUARE);
      const span = size + (size - 1) * TRAIL_GAP;
      const byWidth = Math.floor(stage.clientWidth / span);
      if (!(byWidth > 0)) return; // no layout (unit tests)
      const cell = Math.max(MIN_SQUARE, Math.min(max, byWidth));
      set(cell);
      shrinkToFit({
        size: cell,
        floor: MIN_SQUARE,
        passes: 3,
        perPixel: span,
        set,
        parts: () => [...section.children, ...play.children],
      });
    },
    [size, ...keys],
  );
}
