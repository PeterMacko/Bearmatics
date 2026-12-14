// SCRUM-416 AC2: 10,000 seeded puzzles per level. Each has the level's size, number count and wall
// count; the numbers run 1..N along the generated line (1 on its first square, N on its last);
// the line is a valid answer (independent checker isSolved); walls are unique side-by-side pairs
// that never cut the line. Also prints the variety of 4x4 lines.
import { expect, test } from 'vitest';
import { seeded } from '../testing/seeded';
import {
  generateTrail,
  isSolved,
  TRAIL_LEVELS,
  TRAIL_SPECS,
  type TrailGeneratorStats,
  type TrailPuzzle,
} from './numberTrail';

const COUNT = 10_000;

/** Every problem of one puzzle (empty = fine); independent of the engine's own helpers. */
function problems(p: TrailPuzzle): string[] {
  const out: string[] = [];
  const { size, numbers, walls } = TRAIL_SPECS[p.level];
  const total = size * size;
  if (p.size !== size) out.push('size');
  if (p.clues.length !== numbers) out.push('number count');
  if (p.walls.length !== walls) out.push('wall count');
  if (p.solution.length !== total || new Set(p.solution).size !== total) out.push('line squares');
  if (p.clues[0] !== p.solution[0]) out.push('1 not at the start');
  if (p.clues.at(-1) !== p.solution.at(-1)) out.push('N not at the end');
  const at = p.clues.map((s) => p.solution.indexOf(s));
  if (!at.every((pos, k) => pos >= 0 && (k === 0 || pos > at[k - 1]))) out.push('numbers order');
  if (!at.every((pos, k) => k === 0 || pos - at[k - 1] >= 2)) out.push('numbers too close');
  if (!isSolved(p, p.solution)) out.push('line not solved');
  const keys = new Set<number>();
  for (const [a, b] of p.walls) {
    const side = Math.floor(a / size) === Math.floor(b / size) && b - a === 1;
    if (a >= b || b >= total || a < 0 || !(side || b - a === size)) out.push(`wall ${a}|${b}`);
    if (keys.has(a * total + b)) out.push(`wall ${a}|${b} twice`);
    keys.add(a * total + b);
    if (Math.abs(p.solution.indexOf(a) - p.solution.indexOf(b)) === 1) {
      out.push(`wall ${a}|${b} cuts the line`);
    }
  }
  return out;
}

for (const level of TRAIL_LEVELS) {
  test(`level ${level}: ${COUNT} seeded puzzles without a failure`, () => {
    const random = seeded(41600 + level);
    // Counters passed in (review I6: no counter in production code).
    const stats: TrailGeneratorStats = { restarts: 0, fallbacks: 0 };
    const started = performance.now();
    const failures: string[] = [];
    const lines = new Set<string>();
    for (let i = 0; i < COUNT; i++) {
      const p = generateTrail(level, random, stats);
      const found = problems(p);
      if (found.length > 0 && failures.length < 5) failures.push(`#${i}: ${found.join(', ')}`);
      if (i < 1000) lines.add(p.solution.join(','));
    }
    const seconds = ((performance.now() - started) / 1000).toFixed(2);
    process.stdout.write(
      `Number trail level ${level}: ${COUNT} puzzles in ${seconds} s, ` +
        `${lines.size} distinct lines in the first 1,000, ` +
        `${stats.restarts} search restarts, ${stats.fallbacks} snake fallbacks\n`,
    );
    expect(failures).toEqual([]);
    // variety: well over half of the 552 possible 4x4 lines, not just snakes
    if (TRAIL_SPECS[level].size === 4) expect(lines.size).toBeGreaterThan(300);
  }, 120_000);
}
