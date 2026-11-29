import type { CSSProperties, RefObject } from 'react';
import { boardCells, sameCell, type Cell } from '../cell';
import { GRID_SIZE, type Arrow, type BearPuzzle } from './bearPath';
import { GridBear, HoneyPot, Paw, QuestionBalloon, Stone } from './LogicArt';
import { balloonSide, type useIdleBalloon } from './useIdleBalloon';

const CELLS = boardCells(GRID_SIZE);

/**
 * The Logic board (a picture with one label): the cells with stones, honey and paw dots of a
 * wrong walk, and the bear on top (its "?" balloon while idle). Focused on a new puzzle.
 */
export default function LogicBoard({
  boardRef,
  label,
  puzzle,
  paws,
  bearAt,
  bumped,
  snap,
  mood,
  balloon,
  reduced,
}: {
  boardRef: RefObject<HTMLDivElement | null>;
  label: string;
  puzzle: BearPuzzle;
  paws: readonly Cell[];
  bearAt: Cell;
  /** The arrow the bear bumped on (edge or stone), shown as a small push that way. */
  bumped: Arrow | null;
  /** The bear jumps (no slide) back to the start. */
  snap: boolean;
  mood: 'neutral' | 'happy' | 'sad';
  balloon: ReturnType<typeof useIdleBalloon>;
  reduced: boolean;
}) {
  const stones = puzzle.stones ?? [];
  return (
    <div
      ref={boardRef}
      className="logic-board"
      role="img"
      tabIndex={-1}
      aria-label={label}
      aria-describedby="logic-keys"
    >
      {CELLS.map((cell) => (
        <span
          key={`${cell.row}-${cell.col}`}
          className="logic-cell"
          data-dark={(cell.row + cell.col) % 2 === 1 || undefined}
          data-paw={paws.some((p) => sameCell(p, cell)) || undefined}
        >
          {stones.some((stone) => sameCell(stone, cell)) && (
            <span className="logic-stone">
              <Stone />
            </span>
          )}
          {sameCell(cell, puzzle.honey) && (
            <span className="logic-honey">
              <HoneyPot />
            </span>
          )}
          {paws.some((p) => sameCell(p, cell)) && (
            <span className="logic-paw">
              <Paw />
            </span>
          )}
        </span>
      ))}
      <span
        className="logic-bear"
        data-bump={bumped ?? undefined}
        data-snap={snap || undefined}
        style={{ '--row': bearAt.row, '--col': bearAt.col } as CSSProperties}
      >
        <GridBear mood={mood} />
        {balloon !== 'hidden' && (
          <span
            className="logic-balloon"
            data-side={balloonSide(bearAt)}
            data-phase={balloon}
            data-still={reduced || undefined}
            aria-hidden="true"
          >
            <QuestionBalloon side={balloonSide(bearAt)} />
          </span>
        )}
      </span>
    </div>
  );
}
