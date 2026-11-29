import { inCompactLesson, shrinkToFit, useSectionFit } from '../lesson/fitToPage';

/** Grid cells are never smaller than this (scope 7: at least 56 px). */
export const MIN_CELL = 56;
/** Largest cell: phones (compact lessons) and larger windows. */
export const MAX_CELL = { compact: 76, wide: 96 } as const;
/** The board is 4 cells high and 4 wide. */
const ROWS = 4;
const COLS = 4;
/** The board's 2 px border on both sides (CSS .logic-board). */
const BOARD_BORDERS = 4;

/**
 * Sizes the logic board (`--cell` on the lesson section) to the room the screen really has:
 * start at the largest cell that fits the stage's width, then shrink by however much the page
 * overflows (the board is 4 cells high), never below MIN_CELL (then the page may scroll, e.g.
 * very large text). Same approach as the English word squares (useWordGrid).
 */
export default function useBoardFit(...keys: unknown[]) {
  return useSectionFit((section) => {
    const stage = section.querySelector<HTMLElement>('.logic-stage');
    const play = section.querySelector<HTMLElement>('.logic-play');
    if (!stage || !play) return;
    const style = getComputedStyle(section);
    const gap = parseFloat(style.getPropertyValue('--cell-gap')) || 4;
    const pad = parseFloat(style.getPropertyValue('--board-pad')) || 6;
    const max = inCompactLesson(section) ? MAX_CELL.compact : MAX_CELL.wide;
    const set = (cell: number) => section.style.setProperty('--cell', `${cell}px`);
    set(MIN_CELL);
    const byWidth = Math.floor(
      (stage.clientWidth - 2 * pad - BOARD_BORDERS - (COLS - 1) * gap) / COLS,
    );
    if (!(byWidth > 0)) return; // no layout (unit tests)
    const cell = Math.min(max, byWidth);
    set(cell);
    shrinkToFit({
      size: cell,
      floor: Math.min(MIN_CELL, byWidth),
      passes: 3,
      perPixel: ROWS,
      set,
      parts: () => play.children,
    });
  }, keys);
}
