// SCRUM-416 AC6 (engine part): Show me removes only wrong steps and always points to a square that
// leads to a finished board. Hand-made 4x4 cases plus 1,000 seeded random partial lines per level.
import { describe, expect, test } from 'vitest';
import { seeded } from '../testing/seeded';
import {
  canStep,
  generateTrail,
  isSolved,
  showMe,
  showMeSearch,
  solveTrail,
  TRAIL_LEVELS,
  type TrailPuzzle,
} from './numberTrail';

//  0  1  2  3      numbers: 1 on 0, 2 on 3, 3 on 6, 4 on 9, 5 on 12
//  4  5  6  7      walls: between 1|5 and 8|12
//  8  9 10 11      exactly two full lines exist: SNAKE and OTHER
// 12 13 14 15
const SNAKE = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12];
const OTHER = [0, 1, 2, 3, 7, 11, 15, 14, 10, 6, 5, 4, 8, 9, 13, 12];
const P: TrailPuzzle = {
  level: 9,
  size: 4,
  clues: [0, 3, 6, 9, 12],
  walls: [
    [1, 5],
    [8, 12],
  ],
  solution: SNAKE,
};

/** The board can be finished from `line` + `next` (checked by completing it and isSolved). */
function finishes(puzzle: TrailPuzzle, line: readonly number[], next: number) {
  const full = solveTrail(puzzle, [...line, next]);
  return full !== null && isSolved(puzzle, full);
}

describe('solveTrail', () => {
  test('finds a full line from a good start and none from a bad one', () => {
    expect(solveTrail(P, [0])).not.toBeNull();
    expect(solveTrail(P, [0, 1, 2, 3, 7, 11])).toEqual(OTHER);
    expect(solveTrail(P, [0, 1, 2, 3, 7, 6, 5])).toEqual(SNAKE);
    expect(solveTrail(P, [0, 1, 2, 3, 7, 6, 10])).toBeNull();
    expect(solveTrail(P, [0, 4])).toBeNull();
    expect(solveTrail(P, SNAKE)).toEqual(SNAKE);
    expect(solveTrail(P, [1, 2])).toBeNull(); // not starting on 1
    expect(solveTrail(P, [0, 2])).toBeNull(); // jump
  });
});

describe('showMe (hand-made)', () => {
  test('a right line stays whole; next is a good step', () => {
    const line = [0, 1, 2, 3, 7];
    const { keep, next } = showMe(P, line);
    expect(keep).toBe(5);
    expect([6, 11]).toContain(next);
    expect(finishes(P, line, next as number)).toBe(true);
  });
  test('a right line different from the generated one stays whole', () => {
    expect(showMe(P, OTHER.slice(0, 9))).toEqual({ keep: 9, next: 6 });
  });
  test('an empty line or just the "1": keep 1, next leads to a full board', () => {
    for (const line of [[], [0]]) {
      const { keep, next } = showMe(P, line);
      expect(keep).toBe(1);
      expect(next).toBe(1); // 0 -> 4 cannot be finished (the corner 0 side gets boxed in)
      expect(finishes(P, [0], next as number)).toBe(true);
    }
  });
  test('a wrong detour is cut exactly at the last good square', () => {
    // OTHER goes 11 -> 15; this line turns 11 -> 10 -> 14
    expect(showMe(P, [0, 1, 2, 3, 7, 11, 10, 14])).toEqual({ keep: 6, next: 15 });
    // SNAKE goes 6 -> 5; this line turns 6 -> 10
    expect(showMe(P, [0, 1, 2, 3, 7, 6, 10, 11])).toEqual({ keep: 6, next: 5 });
  });
  test('a line that boxed in a corner is cut', () => {
    // 12 (the last number) is left alone in the corner: 13 is used and 8|12 has a wall
    const boxed = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 13, 14, 15, 11, 10];
    expect(showMe(P, boxed)).toEqual({ keep: 10, next: 10 });
  });
  test('a line ending on a dead end is cut', () => {
    // ends on 8 with every way on blocked (4 and 9 used, wall to 12)
    const deadEnd = [0, 1, 2, 3, 7, 6, 10, 11, 15, 14, 13, 9, 5, 4, 8];
    expect(showMe(P, deadEnd)).toEqual({ keep: 6, next: 5 });
  });
  test('a full solved line: keep all, next null', () => {
    expect(showMe(P, SNAKE)).toEqual({ keep: 16, next: null });
    expect(showMe(P, OTHER)).toEqual({ keep: 16, next: null });
  });
  test('invalid lines (cannot come from the screen) do not throw: longest legal start', () => {
    expect(showMe(P, [5, 6, 7])).toEqual({ keep: 1, next: 1 });
    expect(showMe(P, [0, 1, 2, 3, 6, 5])).toEqual({ keep: 4, next: 7 }); // diagonal 3 -> 6
    expect(showMe(P, [0, 1, 5, 4])).toEqual({ keep: 2, next: 2 }); // through the wall 1|5
    expect(showMe(P, [0, 1, 2, 3, 7, 7])).toEqual({ keep: 5, next: 6 }); // re-use
    expect(showMe(P, [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12, 12])).toEqual({
      keep: 16,
      next: null,
    });
  });
  test('with no node budget left it falls back to the generated line', () => {
    const r = showMeSearch(P, [0, 1, 2, 3, 7, 11, 15], 0);
    expect(r).toEqual({ keep: 5, next: 6, budgetHit: true });
    expect(finishes(P, SNAKE.slice(0, 5), 6)).toBe(true);
  });
});

/** A random legal partial line: sometimes along the generated line first, then random steps. */
function randomLine(p: TrailPuzzle, random: () => number): number[] {
  const total = p.size * p.size;
  const length = 2 + Math.floor(random() * (total - 2));
  const line = p.solution.slice(0, random() < 0.5 ? 1 : 1 + Math.floor(random() * length));
  while (line.length < length) {
    const options: number[] = [];
    for (let s = 0; s < total; s++) if (canStep(p, line, s)) options.push(s);
    if (options.length === 0) break;
    line.push(options[Math.floor(random() * options.length)]);
  }
  return line;
}

describe('showMe (1,000 seeded random partial lines per level)', () => {
  for (const level of TRAIL_LEVELS) {
    test(`level ${level}`, () => {
      const random = seeded(4160 + level);
      let budgetHits = 0;
      let cuts = 0;
      for (let i = 0; i < 1000; i++) {
        const p = generateTrail(level, random);
        const line = randomLine(p, random);
        const { keep, next, budgetHit } = showMeSearch(p, line);
        if (budgetHit) budgetHits++;
        expect(keep).toBeGreaterThanOrEqual(1);
        expect(keep).toBeLessThanOrEqual(line.length);
        const kept = line.slice(0, keep);
        if (next === null) {
          expect(isSolved(p, kept)).toBe(true);
          continue;
        }
        expect(canStep(p, kept, next)).toBe(true);
        expect(finishes(p, kept, next)).toBe(true);
        // only wrong steps go: one more square of the child's line could not be finished
        if (keep < line.length) {
          cuts++;
          if (!budgetHit) expect(solveTrail(p, line.slice(0, keep + 1))).toBeNull();
        }
      }
      process.stdout.write(
        `Number trail level ${level}: 1,000 Show me calls, ${cuts} cut, ${budgetHits} budget fallbacks\n`,
      );
    });
  }
});
