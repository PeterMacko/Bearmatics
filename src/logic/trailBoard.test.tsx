import { describe, expect, test } from 'vitest';
import type { TrailPuzzle } from './numberTrail';
import {
  backStep,
  dragTo,
  keyStep,
  press,
  startLine,
  TRAIL_LESSON_SIZE,
  trailPoints,
} from './trailBoard';

// SCRUM-417: the drawing rules over the engine. Board (4×4, squares r*4+c):
//    0  1  2  3        numbers: 1 on 0, 2 on 3, 3 on 8, 4 (the end) on 12
//    4  5  6  7        walls: between 6 and 10, between 9 and 13
//    8  9 10 11
//   12 13 14 15
const puzzle: TrailPuzzle = {
  level: 10,
  size: 4,
  clues: [0, 3, 8, 12],
  walls: [
    [6, 10],
    [9, 13],
  ],
  solution: [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12],
};

describe('press (pointer down or a tap)', () => {
  test('on the "1" or the end: drag from there, nothing cut', () => {
    expect(press(puzzle, [0], 0)).toEqual({ line: [0], drag: true });
    const line = [0, 1, 2];
    expect(press(puzzle, line, 2)).toEqual({ line, drag: true });
    expect(press(puzzle, line, 2).line).toBe(line);
  });
  test('on a square of the line: cut back to it (the "1" too)', () => {
    expect(press(puzzle, [0, 1, 2, 6, 5], 1)).toEqual({ line: [0, 1], drag: true });
    expect(press(puzzle, [0, 1, 2, 6, 5], 0)).toEqual({ line: [0], drag: true });
  });
  test('on an allowed empty neighbour of the end: a tap extends by one', () => {
    expect(press(puzzle, [0], 1)).toEqual({ line: [0, 1], drag: true });
    expect(press(puzzle, [0], 4)).toEqual({ line: [0, 4], drag: true });
  });
  test('anywhere else: nothing (no error state)', () => {
    const line = [0, 1];
    for (const square of [3, 15, 10, 7, 4])
      expect(press(puzzle, line, square)).toEqual({ line, drag: false });
    // A number that is not next (3 before 2).
    expect(press(puzzle, [0, 4], 8)).toEqual({ line: [0, 4], drag: false });
  });
});

describe('dragTo (the pointer enters a square while drawing)', () => {
  test('extend onto an allowed neighbour', () => {
    expect(dragTo(puzzle, [0], 1)).toEqual([0, 1]);
    expect(dragTo(puzzle, [0, 1], 5)).toEqual([0, 1, 5]);
  });
  test('back-drag: entering the square before the end removes the end, again and again', () => {
    let line = dragTo(puzzle, [0, 1, 2, 6, 5], 6);
    expect(line).toEqual([0, 1, 2, 6]);
    line = dragTo(puzzle, line, 2);
    expect(line).toEqual([0, 1, 2]);
    line = dragTo(puzzle, line, 1);
    expect(line).toEqual([0, 1]);
    expect(dragTo(puzzle, line, 0)).toEqual([0]);
  });
  test('the end itself changes nothing', () => {
    const line = [0, 1];
    expect(dragTo(puzzle, line, 1)).toBe(line);
  });
  test('a fast drag that skipped squares in a row steps through them', () => {
    expect(dragTo(puzzle, [0], 2)).toEqual([0, 1, 2]);
    // To the "2" on 3: every step is allowed (2 is next).
    expect(dragTo(puzzle, [0], 3)).toEqual([0, 1, 2, 3]);
    // Down a column.
    expect(dragTo(puzzle, [0, 1], 9)).toEqual([0, 1, 5, 9]);
    // Along a row.
    expect(dragTo(puzzle, [0, 1, 5], 7)).toEqual([0, 1, 5, 6, 7]);
  });
  test('a skipped run stops at the last allowed square (number not next, wall, used square)', () => {
    // Down the first column to 12 (the "3" on 8 is not next yet): stops on 4.
    expect(dragTo(puzzle, [0], 12)).toEqual([0, 4]);
    // Down column 1 over the wall 9|13: stops on 9.
    expect(dragTo(puzzle, [0, 1, 5], 13)).toEqual([0, 1, 5, 9]);
    // Over a used square (1) toward 0: nothing.
    const line = [0, 1, 5, 6, 2];
    expect(dragTo(puzzle, line, 0)).toBe(line);
  });
  test('a fast drag back along the line removes the skipped squares too (straight run only)', () => {
    expect(dragTo(puzzle, [0, 1, 2, 3], 1)).toEqual([0, 1]);
    expect(dragTo(puzzle, [0, 1, 2, 3], 0)).toEqual([0]);
    // Back over 2 to 1, but 1 is not the square before 2 on the line: only 3 comes off.
    expect(dragTo(puzzle, [0, 1, 5, 6, 2, 3], 1)).toEqual([0, 1, 5, 6, 2]);
    // Not in a straight row/column with the end: ignored.
    const line = [0, 1, 5, 6, 2, 3];
    expect(dragTo(puzzle, line, 5)).toBe(line);
  });
  test('diagonal, walls, used squares and numbers out of turn are ignored', () => {
    const line = [0, 1, 5, 9];
    expect(dragTo(puzzle, line, 14)).toBe(line); // diagonal
    expect(dragTo(puzzle, line, 13)).toBe(line); // through the wall 9|13
    expect(dragTo(puzzle, [0, 1, 5, 4], 0)).toEqual([0, 1, 5, 4]); // the "1" again (used)
    expect(dragTo(puzzle, [0, 4], 8)).toEqual([0, 4]); // "3" before "2"
    // The last number only as the last empty square.
    const early = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 13];
    expect(dragTo(puzzle, early, 12)).toBe(early);
  });
});

describe('keys', () => {
  test('arrows move the end one step when allowed, else nothing', () => {
    expect(keyStep(puzzle, [0], 'right')).toEqual([0, 1]);
    expect(keyStep(puzzle, [0], 'down')).toEqual([0, 4]);
    const line = [0];
    expect(keyStep(puzzle, line, 'up')).toBe(line); // the edge
    expect(keyStep(puzzle, line, 'left')).toBe(line);
    const walled = [0, 1, 5, 9];
    expect(keyStep(puzzle, walled, 'down')).toBe(walled); // a wall
    const back = [0, 1];
    expect(keyStep(puzzle, back, 'left')).toBe(back); // used square: no step back by arrow
  });
  test('Backspace removes the last step, never the "1"', () => {
    expect(backStep([0, 1, 5])).toEqual([0, 1]);
    const one = [0];
    expect(backStep(one)).toBe(one);
  });
  test('Start again: just the "1"', () => {
    expect(startLine(puzzle)).toEqual([0]);
  });
});

describe('points (SCRUM-413 scope 5)', () => {
  test('size 5 for levels 1-2, 10 for levels 3-4; half rounded up after Next step', () => {
    expect(TRAIL_LESSON_SIZE).toEqual({ 9: 5, 10: 5, 11: 10, 12: 10 });
    expect([trailPoints(5, false), trailPoints(5, true)]).toEqual([5, 3]);
    expect([trailPoints(10, false), trailPoints(10, true)]).toEqual([10, 5]);
  });
});
