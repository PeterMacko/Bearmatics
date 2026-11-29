import { inCompactLesson, shrinkToFit, useSectionFit } from '../lesson/fitToPage';
import { boardShape, type PexesoPairs } from './pexeso';

/** Cards are never smaller than this (AC 3: 48 px touch targets); then the page may scroll. */
const MIN_CARD = 48;
/** Largest card: phones (compact lessons) and larger windows. */
const MAX_CARD = { compact: 96, wide: 128 } as const;
/** Room kept free beside the board, in px (the board itself has no border). */
const BOARD_SLACK = 2;

/**
 * The board's shape follows the layout viewport: portrait 3x4 / 4x5 / 5x6, landscape (and wide
 * windows) 4x3 / 5x4 / 6x5. Keyed on `documentElement.clientWidth/clientHeight` (never
 * innerWidth/innerHeight, which grow while a mobile browser zooms out an overflowing page).
 */
const isLandscape = () => {
  const root = document.documentElement;
  const width = root.clientWidth || window.innerWidth;
  const height = root.clientHeight || window.innerHeight;
  return width > height;
};

/**
 * Sizes the Pexeso board (`--card`, `--cols`, `--rows` on the lesson section) to the room the
 * screen has: the largest card that fits the stage's width, then shrink by however much the
 * page overflows, never below MIN_CARD. Same approach as useBoardFit / usePatternFit.
 */
export default function usePexesoFit(pairs: PexesoPairs, ...keys: unknown[]) {
  return useSectionFit(
    (section) => {
      const stage = section.querySelector<HTMLElement>('.pexeso-stage');
      // The board is measured as the whole section below; it only has to be there.
      if (!stage || !section.querySelector('.pexeso-board')) return;
      const { cols, rows } = boardShape(pairs, isLandscape());
      section.style.setProperty('--cols', String(cols));
      section.style.setProperty('--rows', String(rows));
      section.dataset.shape = `${cols}x${rows}`;
      const gap = parseFloat(getComputedStyle(section).getPropertyValue('--card-gap')) || 6;
      const max = inCompactLesson(section) ? MAX_CARD.compact : MAX_CARD.wide;
      const set = (card: number) => section.style.setProperty('--card', `${card}px`);
      set(MIN_CARD);
      const byWidth = Math.floor((stage.clientWidth - BOARD_SLACK - (cols - 1) * gap) / cols);
      if (!(byWidth > 0)) return; // no layout (unit tests)
      const card = Math.min(max, byWidth);
      set(card);
      shrinkToFit({
        size: card,
        floor: Math.min(MIN_CARD, byWidth),
        passes: 4,
        perPixel: rows,
        set,
        parts: () => [section],
      });
    },
    [pairs, ...keys],
  );
}
