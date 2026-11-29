import { fill, type Copy } from '../i18n';
import type { Cell } from '../cell';
import type { Feedback } from '../session';
import type { Arrow, BearPuzzle } from './bearPath';

/** How a wrong walk ended (null while there is no result on screen). */
export type WalkOutcome = 'bumped' | 'stone' | 'missed' | null;

const fromOne = (cell: Cell) => ({ row: cell.row + 1, col: cell.col + 1 });

/** The board's label: where the bear and the honey are, then the stones (rows/columns from 1). */
export function boardLabel(t: Copy, puzzle: BearPuzzle): string {
  const stones = puzzle.stones ?? [];
  return [
    fill(t.logicBoard, {
      bearRow: fromOne(puzzle.bear).row,
      bearCol: fromOne(puzzle.bear).col,
      honeyRow: fromOne(puzzle.honey).row,
      honeyCol: fromOne(puzzle.honey).col,
    }),
    stones.length > 0 &&
      fill(stones.length === 1 ? t.logicStone : t.logicStones, {
        cells: stones.map((stone) => fill(t.logicCell, fromOne(stone))).join(t.logicAnd),
      }),
  ]
    .filter(Boolean)
    .join(' ');
}

/** The arrow slots' label: the planned arrows in words, or "no arrows". */
export function slotsLabel(t: Copy, arrows: readonly Arrow[]): string {
  return fill(t.arrowSlots, {
    list: arrows.length ? arrows.map((a) => t.arrowWords[a]).join(', ') : t.noArrows,
  });
}

/** The feedback line after a walk: right, or why it was wrong (stone, edge, missed the honey). */
export function walkMessage(t: Copy, feedback: Feedback, outcome: WalkOutcome): string {
  if (feedback === 'correct') return t.logicCorrect;
  if (feedback !== 'incorrect') return '';
  if (outcome === 'stone') return t.logicStoneBumped;
  if (outcome === 'bumped') return t.logicBumped;
  return t.logicIncorrect;
}
