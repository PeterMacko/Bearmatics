// SCRUM-417: Number trail drawing on the board (finger, mouse and keys), as pure functions over
// the engine (src/logic/numberTrail.ts asks every step `canStep`). The line always starts with the
// "1" square; nothing here ever makes a wrong step, so there is no error state.
import { canStep, type TrailLevel, type TrailPuzzle } from './numberTrail';

export type Line = readonly number[];

/** Gap between squares as a share of a square's side (CSS gap and the line's SVG agree). */
export const TRAIL_GAP = 0.06;

/** Lesson size (= points without help) per level: 5 for the small boards, 10 for the big ones. */
export const TRAIL_LESSON_SIZE: Readonly<Record<TrailLevel, 5 | 10>> = {
  9: 5,
  10: 5,
  11: 10,
  12: 10,
};

/** Points of a solved puzzle: the lesson size, or half of it rounded up after Next step. */
export const trailPoints = (size: number, helped: boolean) => (helped ? Math.ceil(size / 2) : size);

/** A line that is just the "1" square (Start again, a new puzzle). */
export const startLine = (puzzle: TrailPuzzle): Line => [puzzle.clues[0]];

const rowOf = (puzzle: TrailPuzzle, square: number) => Math.floor(square / puzzle.size);
const colOf = (puzzle: TrailPuzzle, square: number) => square % puzzle.size;

/**
 * The squares strictly between `from` and `to` when both are in one row or one column (in order
 * from `from`), else null (also for neighbours: then the list is empty).
 */
function between(puzzle: TrailPuzzle, from: number, to: number): number[] | null {
  const [r0, c0, r1, c1] = [
    rowOf(puzzle, from),
    colOf(puzzle, from),
    rowOf(puzzle, to),
    colOf(puzzle, to),
  ];
  if (r0 !== r1 && c0 !== c1) return null;
  const step = r0 === r1 ? Math.sign(c1 - c0) : Math.sign(r1 - r0) * puzzle.size;
  const out: number[] = [];
  for (let s = from + step; s !== to; s += step) out.push(s);
  return out;
}

/**
 * A press (pointerdown, or a tap with Enter/Space) on `square`: on the line (the "1", the end or
 * any square in between) it cuts the line back to that square; an empty square the line may grow
 * onto is added (a tap extends by one). `drag`: whether a drag starts from here (the pointer
 * then follows `dragTo`). Anything else changes nothing.
 */
export function press(
  puzzle: TrailPuzzle,
  line: Line,
  square: number,
): { line: Line; drag: boolean } {
  const at = line.indexOf(square);
  if (at >= 0) return { line: at === line.length - 1 ? line : line.slice(0, at + 1), drag: true };
  if (canStep(puzzle, line, square)) return { line: [...line, square], drag: true };
  return { line, drag: false };
}

/**
 * The pointer of a drag entered `square`. The square before the end: the end comes off (drag
 * back, repeatable). A square the line may grow onto: it is added. A fast drag that skipped
 * squares in a straight row or column steps through the squares between as long as every step is
 * allowed (forward) or they are the line's own last squares (backward), and stops at the last
 * allowed one. Anything else (a diagonal, a used square, a wall, a number not next) is ignored.
 */
export function dragTo(puzzle: TrailPuzzle, line: Line, square: number): Line {
  const end = line[line.length - 1];
  if (square === end) return line;
  const at = line.indexOf(square);
  const path = between(puzzle, end, square);
  if (at >= 0) {
    // Back over the line: only along its own last squares, in a straight row/column.
    if (!path) return line;
    const back = [...path, square];
    let keep = line.length;
    for (const s of back) {
      if (keep >= 2 && line[keep - 2] === s) keep--;
      else break;
    }
    return keep === line.length ? line : line.slice(0, keep);
  }
  if (!path) return line;
  let next = line;
  for (const s of [...path, square]) {
    if (!canStep(puzzle, next, s)) break;
    next = [...next, s];
  }
  return next;
}

export type Direction = 'up' | 'down' | 'left' | 'right';

/** The square next to `square` in a direction, or null at the board's edge. */
export function neighbourIn(puzzle: TrailPuzzle, square: number, direction: Direction) {
  const r = rowOf(puzzle, square);
  const c = colOf(puzzle, square);
  const n = puzzle.size;
  if (direction === 'up') return r > 0 ? square - n : null;
  if (direction === 'down') return r < n - 1 ? square + n : null;
  if (direction === 'left') return c > 0 ? square - 1 : null;
  return c < n - 1 ? square + 1 : null;
}

/**
 * An arrow key: the line's end moves one square that way when the line may grow there;
 * otherwise nothing happens (Backspace takes a step back).
 */
export function keyStep(puzzle: TrailPuzzle, line: Line, direction: Direction): Line {
  const target = neighbourIn(puzzle, line[line.length - 1], direction);
  return target !== null && canStep(puzzle, line, target) ? [...line, target] : line;
}

/** Backspace: the last step comes off (never the "1"). */
export const backStep = (line: Line): Line => (line.length > 1 ? line.slice(0, -1) : line);
