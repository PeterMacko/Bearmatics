import { useEffect, useRef, type CSSProperties, type PointerEvent, type RefObject } from 'react';
import { fill, type Copy } from '../i18n';
import { tooSoonAfter, useAppearedAt } from '../tapGuard';
import { hasWall, numberAt, type TrailPuzzle } from './numberTrail';
import { dragTo, press, TRAIL_GAP, type BoardPoint, type Line } from './trailBoard';

/** How long after a pointer press its own click is ignored (the press already acted). */
const CLICK_AFTER_PRESS_MS = 800;

/** One square's accessible name: "row 2, column 3, number 4, on the line, wall on the right". */
export function squareName(t: Copy, puzzle: TrailPuzzle, line: Line, square: number): string {
  const n = puzzle.size;
  const row = Math.floor(square / n);
  const col = square % n;
  const parts = [fill(t.logicCell, { row: row + 1, col: col + 1 })];
  const number = numberAt(puzzle, square);
  if (number !== null) parts.push(fill(t.trail.number, { n: number }));
  const at = line.indexOf(square);
  if (at >= 0) parts.push(at === line.length - 1 ? t.trail.end : t.trail.onLine);
  const sides = [
    ['up', row > 0 ? square - n : -1],
    ['down', row < n - 1 ? square + n : -1],
    ['left', col > 0 ? square - 1 : -1],
    ['right', col < n - 1 ? square + 1 : -1],
  ] as const;
  for (const [side, other] of sides)
    if (other >= 0 && hasWall(puzzle, square, other)) parts.push(t.trail.walls[side]);
  return parts.join(', ');
}

/**
 * The Number trail board (SCRUM-417): a grid of square buttons with the numbers, the line as a
 * thick rounded SVG polyline through the square centres and the walls as thick bars on the shared
 * edges. Drawing: Pointer Events on the board (finger and mouse alike, `touch-action: none` on the
 * board only, pointer capture, the square under the pointer from the board's geometry). Keys and
 * screen readers: the squares are buttons (Enter/Space = a tap); the arrow keys are handled by the
 * view. The board is one Tab stop: only the line's end square is in the tab order.
 */
export default function NumberTrailBoard({
  t,
  puzzle,
  line,
  hint,
  solved,
  locked,
  balloon,
  boardRef,
  latestLine,
  onLine,
  settleGuard = true,
}: {
  t: Copy;
  puzzle: TrailPuzzle;
  line: Line;
  hint: number | null;
  solved: boolean;
  /** No drawing (the demo shows, or the puzzle is solved). */
  locked: boolean;
  /** The idle "?" balloon at the line's end. */
  balloon: 'hidden' | 'shown' | 'fading';
  boardRef: RefObject<HTMLDivElement | null>;
  /** The line as last set (pointer moves between renders see each other's steps). */
  latestLine: () => Line;
  onLine: (line: Line) => void;
  /**
   * Ignore presses in the board's first 600 ms (one player: the rest of the Start tap). SCRUM-449
   * QA F3: the race passes false: its board appears at go, after the countdown, not under a
   * finger, and the race clock already runs.
   */
  settleGuard?: boolean;
}) {
  const n = puzzle.size;
  const unit = 1 + TRAIL_GAP;
  const extent = n + (n - 1) * TRAIL_GAP;
  const x = (s: number) => (s % n) * unit + 0.5;
  const y = (s: number) => Math.floor(s / n) * unit + 0.5;
  const drag = useRef<{ pointer: number; last: number; at: BoardPoint } | null>(null);
  const pressedAt = useRef(-Infinity);
  // SCRUM-417 choice 14: the board appears under the finger that pressed Start; that tap's second
  // press must not act on a square.
  const appeared = useAppearedAt();
  const end = line[line.length - 1];
  useEffect(() => {
    if (locked) drag.current = null;
  }, [locked]);

  /** A point of the page in board square units (column, row), or null outside the board. */
  const pointAt = (px: number, py: number): BoardPoint | null => {
    const grid = boardRef.current;
    if (!grid) return null;
    const rect = grid.getBoundingClientRect();
    if (!(rect.width > 0)) return null;
    const cell = rect.width / extent;
    const bx = (px - rect.left) / cell;
    const by = (py - rect.top) / cell;
    if (bx < 0 || by < 0 || bx >= extent || by >= extent) return null;
    return { x: bx / unit, y: by / unit };
  };
  /** The square under a board point. */
  const squareOf = (point: BoardPoint) =>
    Math.min(n - 1, Math.floor(point.y)) * n + Math.min(n - 1, Math.floor(point.x));
  const change = (next: Line) => {
    if (next !== latestLine()) onLine(next);
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (locked || event.button > 0 || !event.isPrimary) return;
    // No scrolling, text selection or emulated mouse events while drawing.
    event.preventDefault();
    pressedAt.current = performance.now();
    if (settleGuard && tooSoonAfter(appeared.current)) return;
    const point = pointAt(event.clientX, event.clientY);
    if (point === null) return;
    const square = squareOf(point);
    const result = press(puzzle, latestLine(), square);
    change(result.line);
    if (!result.drag) return;
    drag.current = { pointer: event.pointerId, last: square, at: point };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const now = drag.current;
    if (!now || now.pointer !== event.pointerId || locked) return;
    const point = pointAt(event.clientX, event.clientY);
    if (point === null) return;
    // The previous point tells which side of a cut corner the finger crossed (review M2).
    const from = now.at;
    now.at = point;
    const square = squareOf(point);
    if (square === now.last) return;
    now.last = square;
    change(dragTo(puzzle, latestLine(), square, from));
  };
  const stop = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  };

  return (
    <div
      ref={boardRef}
      className="trail-board"
      role="group"
      aria-label={t.trail.board}
      aria-describedby="trail-keys"
      data-size={n}
      data-solved={solved || undefined}
      style={{ '--n': n } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
    >
      {Array.from({ length: n * n }, (_, square) => {
        const number = numberAt(puzzle, square);
        return (
          <button
            key={square}
            type="button"
            className="trail-square"
            data-square={square}
            data-number={number ?? undefined}
            data-on={line.includes(square) || undefined}
            data-end={square === end || undefined}
            data-hint={square === hint || undefined}
            aria-label={squareName(t, puzzle, line, square)}
            aria-disabled={locked || undefined}
            tabIndex={square === end ? 0 : -1}
            onClick={(event) => {
              // A pointer press already acted (its click follows); keys and screen readers tap.
              // One player: a tap within 600 ms of the board appearing is the rest of the Start tap.
              if (locked || performance.now() - pressedAt.current < CLICK_AFTER_PRESS_MS) return;
              if (event.detail > 1) return;
              if (settleGuard && event.detail > 0 && tooSoonAfter(appeared.current)) return;
              change(press(puzzle, latestLine(), square).line);
            }}
          >
            {number !== null && (
              <span className="trail-number" aria-hidden="true">
                {number}
              </span>
            )}
          </button>
        );
      })}
      <svg
        className="trail-svg"
        viewBox={`0 0 ${extent} ${extent}`}
        aria-hidden="true"
        focusable="false"
      >
        {line.length > 1 && (
          <polyline className="trail-line" points={line.map((s) => `${x(s)},${y(s)}`).join(' ')} />
        )}
        <circle className="trail-line-end" cx={x(end)} cy={y(end)} r={0.17} />
        {puzzle.walls.map(([a, b]) => {
          const row = Math.floor(a / n);
          const col = a % n;
          // Side by side: a vertical bar between them; one above the other: a horizontal one.
          const across = b === a + 1;
          const thick = 0.16;
          const long = 1 + TRAIL_GAP;
          const edge = (k: number) => (k + 1) * unit - TRAIL_GAP / 2 - thick / 2;
          const start = (k: number) => k * unit - TRAIL_GAP / 2;
          return (
            <rect
              key={`${a}-${b}`}
              className="trail-wall"
              data-wall={`${a}-${b}`}
              x={across ? edge(col) : start(col)}
              y={across ? start(row) : edge(row)}
              width={across ? thick : long}
              height={across ? long : thick}
              rx={thick / 2}
            />
          );
        })}
      </svg>
      {balloon !== 'hidden' && (
        <span
          className="trail-balloon"
          data-phase={balloon}
          data-first-row={end < n || undefined}
          aria-hidden="true"
          style={{ '--col': end % n, '--row': Math.floor(end / n) } as CSSProperties}
        >
          ?
        </span>
      )}
    </div>
  );
}
