import { useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { boardCells, sameCell, type Cell } from '../cell';
import { fill, type Copy } from '../i18n';
import { TAP_GAP_MS } from '../tapGuard';
import { GRID, type Puzzle } from './grid';

const CELLS: readonly Cell[] = boardCells(GRID);
const KEY_STEPS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

/**
 * The 6 x 6 letter grid: one tab stop (roving focus, arrow keys move it), found words coloured,
 * the wrong pair flashing, and the guard against the second click of a double tap.
 * `cellRefs` is filled with the cell buttons (the lesson focuses the first one).
 */
export default function SearchGrid({
  t,
  puzzle,
  found,
  selected,
  flash,
  cellRefs,
  onTap,
}: {
  t: Copy;
  puzzle: Puzzle;
  found: readonly number[];
  selected: Cell | null;
  flash: readonly Cell[];
  cellRefs: RefObject<(HTMLButtonElement | null)[]>;
  onTap: (cell: Cell) => void;
}) {
  const [focusCell, setFocusCell] = useState<Cell>({ row: 0, col: 0 });
  /** The letter the last pointer tap marked, and when (the quick-second-tap guard). */
  const markedAt = useRef<{ cell: Cell; at: number } | null>(null);

  /** Colour of a cell: the most recently found word lying on it. */
  const cellWord = (cell: Cell) => {
    for (let i = found.length - 1; i >= 0; i--)
      if (puzzle.words[found[i]].cells.some((c) => sameCell(c, cell))) return found[i];
    return -1;
  };

  const tap = (cell: Cell, e: MouseEvent) => {
    // The second click of a double tap on the marked letter would cancel it: ignore it. Firefox
    // reports a quick second touch tap with detail 1, so a pointer tap on the same letter soon
    // after the tap that marked it counts as part of that tap too. A quick tap on a different
    // letter is a real second tap and goes through; keyboard (detail 0) is never ignored.
    const now = Date.now();
    if (selected && sameCell(selected, cell) && e.detail > 0) {
      const marked = markedAt.current;
      if (
        e.detail > 1 ||
        (marked && sameCell(marked.cell, cell) && now - marked.at < TAP_GAP_MS.letter)
      )
        return;
    }
    markedAt.current = selected || e.detail === 0 ? null : { cell, at: now };
    setFocusCell(cell);
    onTap(cell);
  };
  const moveFocus = (e: KeyboardEvent) => {
    const step = KEY_STEPS[e.key];
    if (!step) return;
    e.preventDefault();
    const row = Math.min(GRID - 1, Math.max(0, focusCell.row + step[0]));
    const col = Math.min(GRID - 1, Math.max(0, focusCell.col + step[1]));
    setFocusCell({ row, col });
    cellRefs.current[row * GRID + col]?.focus();
  };

  return (
    <div
      className="ws-board"
      role="group"
      aria-label={t.searchGrid}
      aria-describedby="ws-keys"
      onKeyDown={moveFocus}
    >
      {CELLS.map((cell, i) => {
        const letter = puzzle.rows[cell.row][cell.col];
        const word = cellWord(cell);
        const name = fill(t.searchCell, { row: cell.row + 1, col: cell.col + 1, letter });
        const isSelected = !!selected && sameCell(selected, cell);
        return (
          <button
            key={i}
            ref={(node) => {
              cellRefs.current[i] = node;
            }}
            type="button"
            className="ws-cell"
            tabIndex={sameCell(cell, focusCell) ? 0 : -1}
            aria-label={word === -1 ? name : fill(t.searchCellFound, { cell: name })}
            aria-pressed={isSelected}
            data-word={word === -1 ? undefined : word}
            data-flash={flash.some((c) => sameCell(c, cell)) || undefined}
            onClick={(e) => tap(cell, e)}
          >
            {letter}
          </button>
        );
      })}
    </div>
  );
}
