// SCRUM-416: Number trail rules (canStep) and the AC3 checker (isSolved) on hand-made 4x4 boards,
// plus quick generator shape checks (the 10,000-puzzle run is in numberTrail.bulk.test.tsx).
import { describe, expect, test } from 'vitest';
import { seeded } from '../testing/seeded';
import {
  canStep,
  fallbackLine,
  generateTrail,
  hasWall,
  isSolved,
  isTrailLevel,
  numberAt,
  TRAIL_LEVELS,
  TRAIL_SPECS,
  type TrailPuzzle,
} from './numberTrail';

//  0  1  2  3      numbers: 1 on 0, 2 on 3, 3 on 6, 4 on 9, 5 on 12
//  4  5  6  7      walls: between 1|5 and 8|12
//  8  9 10 11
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
const NO_WALLS: TrailPuzzle = { ...P, walls: [] };

describe('levels and specs', () => {
  test('levels 9-12 with the approved board table', () => {
    expect(TRAIL_LEVELS).toEqual([9, 10, 11, 12]);
    expect([8, 9, 12, 13].map(isTrailLevel)).toEqual([false, true, true, false]);
    expect(TRAIL_SPECS).toEqual({
      9: { size: 4, numbers: 5, walls: 0 },
      10: { size: 4, numbers: 4, walls: 3 },
      11: { size: 6, numbers: 8, walls: 0 },
      12: { size: 6, numbers: 7, walls: 6 },
    });
  });
});

describe('numberAt and hasWall', () => {
  test('numbers by square', () => {
    expect([0, 3, 6, 9, 12, 1, 15].map((s) => numberAt(P, s))).toEqual([1, 2, 3, 4, 5, null, null]);
  });
  test('walls in either order', () => {
    expect(hasWall(P, 1, 5)).toBe(true);
    expect(hasWall(P, 5, 1)).toBe(true);
    expect(hasWall(P, 12, 8)).toBe(true);
    expect(hasWall(P, 0, 1)).toBe(false);
    expect(hasWall(P, 4, 5)).toBe(false);
  });
});

describe('canStep', () => {
  test('a neighbouring empty square is allowed (up, down, left, right)', () => {
    expect(canStep(P, [0], 1)).toBe(true);
    expect(canStep(P, [0], 4)).toBe(true);
    expect(canStep(P, [0, 1, 2, 3, 7, 6], 5)).toBe(true); // left
    expect(canStep(P, [0, 1, 2, 3, 7, 6], 10)).toBe(true); // down
    expect(canStep(P, [0, 1, 2, 3, 7, 11, 10], 6)).toBe(true); // up onto number 3
    expect(canStep(P, [0, 1, 2], 3)).toBe(true); // right onto number 2
  });
  test('an empty line counts as just the "1" square', () => {
    expect(canStep(P, [], 1)).toBe(true);
    expect(canStep(P, [], 5)).toBe(false);
  });
  test('no diagonal, no jump, no square off the board or across the row end', () => {
    expect(canStep(P, [0, 1, 2, 3, 7, 6], 9)).toBe(false); // diagonal
    expect(canStep(P, [0], 5)).toBe(false); // diagonal
    expect(canStep(P, [0], 2)).toBe(false); // jump
    expect(canStep(P, [0, 1, 2, 3], 4)).toBe(false); // 3 -> 4 wraps to the next row
    expect(canStep(P, [0], -1)).toBe(false);
    expect(canStep(P, [0, 1, 2, 3], 16)).toBe(false);
    expect(canStep(P, [0], 0.5)).toBe(false);
  });
  test('no square already used (including the "1")', () => {
    expect(canStep(P, [0, 1, 2, 3, 7, 6], 2)).toBe(false);
    expect(canStep(P, [0, 4, 5, 9, 10, 6], 5)).toBe(false);
    expect(canStep(P, [0, 1], 0)).toBe(false);
  });
  test('not through a wall', () => {
    expect(canStep(P, [0, 1], 5)).toBe(false);
    expect(canStep(P, [0, 4, 5], 1)).toBe(false); // both directions
    expect(canStep(NO_WALLS, [0, 4, 5], 1)).toBe(true);
    expect(canStep(NO_WALLS, [0, 1], 5)).toBe(true);
    expect(canStep(P, [0, 1, 2, 3, 7, 6, 5, 4], 8)).toBe(true);
  });
  test('a number only when it is next', () => {
    expect(canStep(P, [0, 4], 8)).toBe(true);
    expect(canStep(P, [0, 4, 8], 9)).toBe(false); // 4 before 2
    expect(canStep(P, [0, 1, 2, 3, 7, 11, 10], 9)).toBe(false); // 4 before 3
    expect(canStep(P, [0, 1, 2, 3, 7, 11, 10, 6, 5], 9)).toBe(true); // 4 after 3
    expect(canStep(NO_WALLS, [0, 1, 5, 4, 8], 12)).toBe(false); // 5 before 2
  });
  test('the last number only when it is the last empty square', () => {
    const almost = SNAKE.slice(0, 15); // ends on 13, only 12 left
    expect(canStep(P, almost, 12)).toBe(true);
    const early = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 13]; // numbers 1-4 done, 12 is next to 13
    expect(canStep(P, early, 12)).toBe(false);
    expect(canStep(P, early, 14)).toBe(true);
  });
  test('nothing after a full line', () => {
    for (let s = 0; s < 16; s++) expect(canStep(P, SNAKE, s)).toBe(false);
  });
  test('stepping through a whole valid line is allowed at every step', () => {
    for (const line of [SNAKE, OTHER]) {
      for (let i = 1; i < 16; i++) expect(canStep(P, line.slice(0, i), line[i])).toBe(true);
    }
  });
});

describe('isSolved (AC3)', () => {
  test('accepts the generated line and a different valid line', () => {
    expect(isSolved(P, SNAKE)).toBe(true);
    expect(OTHER).not.toEqual(P.solution);
    expect(isSolved(P, OTHER)).toBe(true);
  });
  test('rejects a missing square', () => {
    expect(isSolved(P, SNAKE.slice(0, 15))).toBe(false);
    expect(
      isSolved(
        P,
        SNAKE.filter((s) => s !== 14),
      ),
    ).toBe(false);
    expect(isSolved(P, [])).toBe(false);
  });
  test('rejects a duplicate square', () => {
    expect(isSolved(P, [...SNAKE.slice(0, 15), 13])).toBe(false);
    expect(isSolved(P, [...SNAKE.slice(0, 14), 14, 12])).toBe(false);
  });
  test('rejects a wrong start and a wrong end', () => {
    expect(isSolved(P, [...SNAKE].reverse())).toBe(false);
    expect(isSolved({ ...NO_WALLS, clues: [0, 3, 6, 9, 15] }, SNAKE)).toBe(false);
    expect(isSolved({ ...NO_WALLS, clues: [1, 3, 6, 9, 12] }, SNAKE)).toBe(false);
  });
  test('rejects numbers out of order', () => {
    const outOfOrder = [0, 1, 2, 3, 7, 11, 15, 14, 13, 9, 10, 6, 5, 4, 8, 12]; // 4 before 3
    expect(isSolved(NO_WALLS, outOfOrder)).toBe(false);
    // the same line with 3 and 4 swapped is fine: the rule is the order, not the squares
    expect(isSolved({ ...NO_WALLS, clues: [0, 3, 9, 6, 12] }, outOfOrder)).toBe(true);
  });
  test('rejects a line through a wall', () => {
    const crossing = [0, 1, 2, 3, 7, 6, 10, 11, 15, 14, 13, 9, 5, 4, 8, 12]; // 8 -> 12
    expect(isSolved(P, crossing)).toBe(false);
    expect(isSolved(NO_WALLS, crossing)).toBe(true);
  });
  test('rejects diagonal steps and jumps', () => {
    const diagonal = [0, 1, 2, 3, 6, 5, 4, 8, 9, 10, 7, 11, 15, 14, 13, 12]; // 3 -> 6, 10 -> 7
    expect(isSolved(P, diagonal)).toBe(false);
    const jump = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 13, 14, 12]; // 15 -> 13
    expect(isSolved(NO_WALLS, jump)).toBe(false);
    const wrap = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 14, 13, 12]; // row ends 3 -> 4
    expect(isSolved({ ...NO_WALLS, clues: [0, 12] }, wrap)).toBe(false);
  });
  test('rejects squares off the board', () => {
    expect(isSolved(P, [...SNAKE.slice(0, 15), 16])).toBe(false);
    expect(isSolved(P, [-1, ...SNAKE.slice(1)])).toBe(false);
  });
});

describe('generateTrail (quick shape checks; bulk run in numberTrail.bulk.test.tsx)', () => {
  for (const level of TRAIL_LEVELS) {
    test(`level ${level}: 200 seeded puzzles have the right shape and are solvable`, () => {
      const random = seeded(416 + level);
      const { size, numbers, walls } = TRAIL_SPECS[level];
      for (let i = 0; i < 200; i++) {
        const p = generateTrail(level, random);
        expect(p.level).toBe(level);
        expect(p.size).toBe(size);
        expect(p.clues).toHaveLength(numbers);
        expect(p.walls).toHaveLength(walls);
        expect(p.solution[0]).toBe(p.clues[0]);
        expect(p.solution.at(-1)).toBe(p.clues.at(-1));
        expect(isSolved(p, p.solution)).toBe(true);
        for (const [a, b] of p.walls) {
          expect(a).toBeLessThan(b);
          expect(Math.abs(p.solution.indexOf(a) - p.solution.indexOf(b))).toBeGreaterThan(1);
        }
      }
    });
  }
  test('the snake fallback is a full line in all 16 symmetries and directions', () => {
    for (const size of [4, 6]) {
      const seen = new Set<string>();
      for (let symmetry = 0; symmetry < 8; symmetry++) {
        for (const direction of [0.25, 0.75]) {
          const values = [(symmetry + 0.5) / 8, direction];
          const line = fallbackLine(size, () => values.shift() as number);
          const puzzle = {
            ...P,
            size: size as 4 | 6,
            walls: [],
            clues: [line[0], line.at(-1) as number],
          };
          expect(isSolved(puzzle, line)).toBe(true);
          seen.add(line.join(','));
        }
      }
      expect(seen.size).toBe(8); // snakes are symmetric in pairs: 8 different lines
    }
  });
  test('works with Math.random by default', () => {
    const p = generateTrail(12);
    expect(isSolved(p, p.solution)).toBe(true);
  });
  test('the same seed gives the same puzzle', () => {
    expect(generateTrail(11, seeded(7))).toEqual(generateTrail(11, seeded(7)));
  });
});
