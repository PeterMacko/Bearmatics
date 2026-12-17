import { act, fireEvent, render } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { copy } from '../i18n';
import NumberTrailBoard from './NumberTrailBoard';
import type { TrailPuzzle } from './numberTrail';
import { TRAIL_GAP, type Line } from './trailBoard';

// SCRUM-417 review I4: drawing with a pointer (finger or mouse) in jsdom, with the board's box
// stubbed: a drag extends the line, a drag back shortens it, a press on the line cuts it, a cut
// corner goes round it (M2), and the click that follows a press does not act twice.

/** 4x4, numbers 1 on 0, 2 on 3, 3 on 8, 4 on 12; no walls. */
const puzzle: TrailPuzzle = {
  level: 9,
  size: 4,
  clues: [0, 3, 8, 12],
  walls: [],
  solution: [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12],
};
/** One board unit (a square) = 100 px; the board starts at (10, 20). */
const UNIT = 100;
const LEFT = 10;
const TOP = 20;
const extent = 4 + 3 * TRAIL_GAP;
/** The page point of a square's centre (or of a point inside it: fx, fy in 0..1). */
const at = (square: number, fx = 0.5, fy = 0.5) => ({
  clientX: LEFT + ((square % 4) * (1 + TRAIL_GAP) + fx) * UNIT,
  clientY: TOP + (Math.floor(square / 4) * (1 + TRAIL_GAP) + fy) * UNIT,
});

let now = 1000;
let lines: Line[] = [];
function Harness({ settleGuard }: { settleGuard?: boolean }) {
  const [line, setLine] = useState<Line>([0]);
  const latest = useRef<Line>(line);
  const boardRef = useRef<HTMLDivElement>(null);
  return (
    <NumberTrailBoard
      t={copy.en}
      puzzle={puzzle}
      line={line}
      hint={null}
      solved={false}
      locked={false}
      balloon="hidden"
      boardRef={boardRef}
      latestLine={() => latest.current}
      settleGuard={settleGuard}
      onLine={(next) => {
        latest.current = next;
        lines.push(next);
        setLine(next);
      }}
    />
  );
}

beforeEach(() => {
  now = 1000;
  lines = [];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const size = this.classList.contains('trail-board') ? extent * UNIT : 0;
    return {
      left: LEFT,
      top: TOP,
      width: size,
      height: size,
      right: LEFT + size,
      bottom: TOP + size,
      x: LEFT,
      y: TOP,
      toJSON: () => ({}),
    } as DOMRect;
  });
});
afterEach(() => vi.restoreAllMocks());

function setup() {
  const view = render(<Harness />);
  now += 700; // past the board's first 600 ms (the rest of the Start tap)
  const board = view.container.querySelector<HTMLElement>('.trail-board')!;
  const onLine = () =>
    [...board.querySelectorAll<HTMLElement>('[data-on]')].map((e) => Number(e.dataset.square));
  const end = () => Number(board.querySelector<HTMLElement>('[data-end]')!.dataset.square);
  const pointer = { pointerId: 7, isPrimary: true, button: 0, pointerType: 'touch' };
  const down = (p: { clientX: number; clientY: number }) =>
    act(() => {
      fireEvent.pointerDown(board, { ...pointer, ...p });
    });
  const move = (p: { clientX: number; clientY: number }) =>
    act(() => {
      fireEvent.pointerMove(board, { ...pointer, ...p });
    });
  const up = (p: { clientX: number; clientY: number }) =>
    act(() => {
      fireEvent.pointerUp(board, { ...pointer, ...p });
    });
  return { board, onLine, end, down, move, up };
}

test('a drag extends the line square by square; moves inside a square do nothing', () => {
  const { onLine, end, down, move, up } = setup();
  down(at(0));
  move(at(0, 0.8, 0.5)); // still in the "1"
  move(at(1));
  move(at(1, 0.9, 0.2));
  move(at(2));
  up(at(2));
  expect(onLine()).toEqual([0, 1, 2]);
  expect(end()).toBe(2);
  expect(lines).toHaveLength(2);
  // After the release, moves draw nothing.
  move(at(6));
  expect(onLine()).toEqual([0, 1, 2]);
});

test('a drag back over the line shortens it, again and again', () => {
  const { onLine, end, down, move, up } = setup();
  down(at(0));
  [1, 2, 6, 5].forEach((s) => move(at(s)));
  expect(end()).toBe(5);
  move(at(6));
  expect(end()).toBe(6);
  move(at(2));
  expect(end()).toBe(2);
  up(at(2));
  expect(onLine()).toEqual([0, 1, 2]);
});

test('a press on the line cuts it back to that square, and its click does not act again', () => {
  const { board, onLine, end, down, move, up } = setup();
  down(at(0));
  [1, 2, 6].forEach((s) => move(at(s)));
  up(at(6));
  now += 1000;
  down(at(1));
  up(at(1));
  expect(onLine()).toEqual([0, 1]);
  expect(end()).toBe(1);
  // The click that follows the press (within 800 ms) is the same tap: nothing more.
  const count = lines.length;
  fireEvent.click(board.querySelector('[data-square="1"]')!, { detail: 1 });
  expect(lines).toHaveLength(count);
});

test('review M2: a cut corner goes round it through the side the finger crossed', () => {
  const { onLine, end, down, move, up } = setup();
  down(at(0));
  move(at(0, 0.5, 0.95)); // the finger heads down (towards 4) ...
  move(at(5)); // ... and lands on the diagonal 5
  up(at(5));
  expect(end()).toBe(5);
  expect(onLine()).toEqual([0, 4, 5]);
});

test('another finger, a second button or a press outside the board draws nothing', () => {
  const { board, onLine, down } = setup();
  act(() => {
    fireEvent.pointerDown(board, { ...at(1), pointerId: 8, isPrimary: false, button: 0 });
  });
  act(() => {
    fireEvent.pointerDown(board, { ...at(1), pointerId: 9, isPrimary: true, button: 2 });
  });
  down({ clientX: LEFT - 5, clientY: TOP + 50 });
  expect(onLine()).toEqual([0]);
});

/** The board 50 ms after it appeared: a press, a drag, and a tap (click) on square 1. */
function pressSoon(settleGuard?: boolean) {
  const view = render(<Harness settleGuard={settleGuard} />);
  now += 50;
  const board = view.container.querySelector<HTMLElement>('.trail-board')!;
  const onLine = () =>
    [...board.querySelectorAll<HTMLElement>('[data-on]')].map((e) => Number(e.dataset.square));
  const pointer = { pointerId: 7, isPrimary: true, button: 0, pointerType: 'touch' };
  act(() => void fireEvent.pointerDown(board, { ...pointer, ...at(0) }));
  act(() => void fireEvent.pointerMove(board, { ...pointer, ...at(1) }));
  act(() => void fireEvent.pointerMove(board, { ...pointer, ...at(2) }));
  act(() => void fireEvent.pointerUp(board, { ...pointer, ...at(2) }));
  const dragged = onLine();
  // A mouse/tap click (no press before it: past the press's own click time) 50 ms in.
  view.unmount();
  const again = render(<Harness settleGuard={settleGuard} />);
  now += 50;
  const board2 = again.container.querySelector<HTMLElement>('.trail-board')!;
  fireEvent.click(board2.querySelector('[data-square="1"]')!, { detail: 1 });
  const tapped = [...board2.querySelectorAll<HTMLElement>('[data-on]')].map((e) =>
    Number(e.dataset.square),
  );
  return { dragged, tapped };
}

test('SCRUM-449 QA F3: the race board (no settle guard) draws a press 50 ms after it appeared', () => {
  expect(pressSoon(false)).toEqual({ dragged: [0, 1, 2], tapped: [0, 1] });
});

test('SCRUM-449 QA F3: one player (default) still ignores a press 50 ms after the board appeared', () => {
  expect(pressSoon()).toEqual({ dragged: [0], tapped: [0] });
});
