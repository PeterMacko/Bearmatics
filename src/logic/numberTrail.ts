// SCRUM-416: Number trail (Logic engine levels 9-12 = Number trail L1-L4). The child draws one line
// through every square of the board, starting on 1, visiting the numbers in order and ending on the
// last number, never crossing a wall. Pure functions; the random source is passed in (seeded in
// tests). Generator: a random line through all squares first (randomised DFS, Warnsdorff ordering
// with random tie-breaks, bounded restarts, deterministic fallback), then numbers on that line and
// walls only where the line does not go, so every puzzle can be solved by construction.

export const TRAIL_LEVELS = [9, 10, 11, 12] as const;
export type TrailLevel = (typeof TRAIL_LEVELS)[number];
export const isTrailLevel = (level: number): level is TrailLevel =>
  (TRAIL_LEVELS as readonly number[]).includes(level);

/** Board size, numbers (incl. start and end) and walls per level (9 = L1 ... 12 = L4). */
export const TRAIL_SPECS: Readonly<
  Record<TrailLevel, { size: 4 | 6; numbers: number; walls: number }>
> = {
  9: { size: 4, numbers: 5, walls: 0 },
  10: { size: 4, numbers: 4, walls: 3 },
  11: { size: 6, numbers: 8, walls: 0 },
  12: { size: 6, numbers: 7, walls: 6 },
};

/** Squares are numbered r * size + c (row-major, from 0). */
export type Wall = readonly [a: number, b: number]; // two side-by-side squares, a < b
export type TrailPuzzle = {
  level: TrailLevel;
  size: 4 | 6;
  /** clues[k] = the square of number k + 1 (clues[0] = start "1", last = end "N"). */
  clues: readonly number[];
  walls: readonly Wall[];
  /** The generated full line (one valid answer; not the only one). */
  solution: readonly number[];
};

/** Whether two squares are side by side (up, down, left or right) on a size x size board. */
function isNeighbour(size: number, a: number, b: number): boolean {
  const n = size * size;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= n || b >= n) {
    return false;
  }
  const ra = Math.floor(a / size);
  const rb = Math.floor(b / size);
  const ca = a % size;
  const cb = b % size;
  return (ra === rb && Math.abs(ca - cb) === 1) || (ca === cb && Math.abs(ra - rb) === 1);
}

/** The side-by-side squares of `square` (no walls considered); cached per board size. */
const neighbourCache = new Map<number, readonly (readonly number[])[]>();
function gridNeighbours(size: number, square: number): readonly number[] {
  let lists = neighbourCache.get(size);
  if (!lists) {
    lists = Array.from({ length: size * size }, (_, s) => {
      const r = Math.floor(s / size);
      const c = s % size;
      const out: number[] = [];
      if (r > 0) out.push(s - size);
      if (r < size - 1) out.push(s + size);
      if (c > 0) out.push(s - 1);
      if (c < size - 1) out.push(s + 1);
      return out;
    });
    neighbourCache.set(size, lists);
  }
  return lists[square];
}

/** The number on a square (1..N) or null. */
export function numberAt(puzzle: TrailPuzzle, square: number): number | null {
  const k = puzzle.clues.indexOf(square);
  return k < 0 ? null : k + 1;
}

export function hasWall(puzzle: TrailPuzzle, a: number, b: number): boolean {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return puzzle.walls.some(([x, y]) => x === lo && y === hi);
}

/** The line as the screen means it: an empty line counts as just the "1" square. */
const lineOf = (puzzle: TrailPuzzle, line: readonly number[]) =>
  line.length === 0 ? [puzzle.clues[0]] : line;

/** Whether the line may grow onto `square` (line[0] is always clues[0]; all rules above). */
export function canStep(puzzle: TrailPuzzle, line: readonly number[], square: number): boolean {
  const path = lineOf(puzzle, line);
  const last = path[path.length - 1];
  if (!isNeighbour(puzzle.size, last, square)) return false; // also rejects off-board / diagonal
  if (path.includes(square)) return false;
  if (hasWall(puzzle, last, square)) return false;
  const number = numberAt(puzzle, square);
  if (number === null) return true;
  const reached = path.reduce((count, s) => (numberAt(puzzle, s) === null ? count : count + 1), 0);
  if (number !== reached + 1) return false;
  if (number === puzzle.clues.length) return path.length === puzzle.size * puzzle.size - 1;
  return true;
}

/** AC3 checker, written independently of canStep (it must not call it). */
export function isSolved(puzzle: TrailPuzzle, line: readonly number[]): boolean {
  const { size, clues } = puzzle;
  const total = size * size;
  if (line.length !== total) return false;
  const seen = new Set<number>();
  for (const s of line) {
    if (!Number.isInteger(s) || s < 0 || s >= total || seen.has(s)) return false;
    seen.add(s);
  }
  if (line[0] !== clues[0] || line[total - 1] !== clues[clues.length - 1]) return false;
  const wallKeys = new Set(puzzle.walls.map(([a, b]) => Math.min(a, b) * total + Math.max(a, b)));
  for (let i = 1; i < total; i++) {
    const a = line[i - 1];
    const b = line[i];
    const dr = Math.abs(Math.floor(a / size) - Math.floor(b / size));
    const dc = Math.abs((a % size) - (b % size));
    if (dr + dc !== 1) return false;
    if (wallKeys.has(Math.min(a, b) * total + Math.max(a, b))) return false;
  }
  const order = line.filter((s) => clues.includes(s)).map((s) => clues.indexOf(s) + 1);
  return order.length === clues.length && order.every((v, i) => v === i + 1);
}

// ---------------------------------------------------------------------------------------------
// Generator

/** Step budget of one line search before it restarts, and the restart cap. */
const LINE_STEP_BUDGET = 300;
const LINE_RESTARTS = 40;

const pick = (n: number, random: () => number) => Math.min(n - 1, Math.floor(random() * n));

/**
 * Remaining-board check for a free-ended line: the empty squares stay connected to `cur`, at most
 * one of them is a dead end (it would be the line's end) and the two square colours still allow
 * one alternating line.
 */
function freeLineOk(size: number, used: Uint8Array, cur: number, left: number): boolean {
  if (left === 0) return true;
  // Parity: the rest alternates colours starting with the colour opposite to cur.
  const colour = (s: number) => (Math.floor(s / size) + (s % size)) & 1;
  let opposite = 0;
  let deadEnds = 0;
  for (let s = 0; s < size * size; s++) {
    if (used[s]) continue;
    if (colour(s) !== colour(cur)) opposite++;
    let degree = 0;
    for (const t of gridNeighbours(size, s)) if (!used[t] || t === cur) degree++;
    if (degree < 2 && ++deadEnds > 1) return false;
  }
  const same = left - opposite;
  if (opposite - same !== 0 && opposite - same !== 1) return false;
  // Connectivity from cur through empty squares.
  const stack = [cur];
  const seen = new Uint8Array(size * size);
  seen[cur] = 1;
  let reached = 0;
  while (stack.length > 0) {
    const s = stack.pop() as number;
    for (const t of gridNeighbours(size, s)) {
      if (!used[t] && !seen[t]) {
        seen[t] = 1;
        reached++;
        stack.push(t);
      }
    }
  }
  return reached === left;
}

/** One bounded randomised DFS for a line through all squares; null when the budget runs out. */
function searchLine(size: number, random: () => number): number[] | null {
  const total = size * size;
  const used = new Uint8Array(total);
  const start = pick(total, random);
  const path = [start];
  used[start] = 1;
  let steps = 0;
  const dfs = (): boolean => {
    if (path.length === total) return true;
    if (++steps > LINE_STEP_BUDGET) return false;
    const cur = path[path.length - 1];
    // Warnsdorff ordering (fewest onward moves first) with random tie-breaks.
    const options = gridNeighbours(size, cur)
      .filter((t) => !used[t])
      .map((t) => ({
        t,
        key: gridNeighbours(size, t).filter((u) => !used[u] && u !== t).length + random() * 2.999,
      }))
      .sort((x, y) => x.key - y.key);
    for (const { t } of options) {
      used[t] = 1;
      path.push(t);
      if (freeLineOk(size, used, t, total - path.length) && dfs()) return true;
      if (steps > LINE_STEP_BUDGET) return false;
      path.pop();
      used[t] = 0;
    }
    return false;
  };
  return dfs() ? path : null;
}

/** Deterministic fallback (exported for tests): a snake (boustrophedon) line under a random symmetry and direction. */
export function fallbackLine(size: number, random: () => number): number[] {
  const snake: number[] = [];
  for (let r = 0; r < size; r++) {
    for (let i = 0; i < size; i++) snake.push(r * size + (r % 2 === 0 ? i : size - 1 - i));
  }
  const symmetry = pick(8, random);
  const map = (s: number) => {
    let r = Math.floor(s / size);
    let c = s % size;
    if (symmetry & 1) c = size - 1 - c;
    if (symmetry & 2) r = size - 1 - r;
    if (symmetry & 4) [r, c] = [c, r];
    return r * size + c;
  };
  const line = snake.map(map);
  return random() < 0.5 ? line : line.reverse();
}

/** Generator counters a caller may pass in (the bulk test's report): restarts and fallbacks. */
export type TrailGeneratorStats = { restarts: number; fallbacks: number };

/** A random line through every square (bounded: restarts with a cap, then the fallback). */
function randomFullLine(size: number, random: () => number, stats?: TrailGeneratorStats): number[] {
  for (let attempt = 0; attempt < LINE_RESTARTS; attempt++) {
    const line = searchLine(size, random);
    // A random direction: the search's start is uniform, its end is not, so this adds variety.
    if (line) return random() < 0.5 ? line : line.reverse();
    if (stats) stats.restarts++;
  }
  if (stats) stats.fallbacks++;
  return fallbackLine(size, random);
}

/** Line positions of the numbers: 0, spread inner ones (target +-1, gap >= 2), last. */
function cluePositions(length: number, numbers: number, random: () => number): number[] {
  const target = (k: number) => Math.round((k * (length - 1)) / (numbers - 1));
  const out = [0];
  for (let k = 1; k < numbers - 1; k++) {
    const shift = pick(3, random) - 1;
    const prev = out[k - 1];
    const ceiling = target(k + 1) - 3; // the next number can still move down by one
    let pos = target(k) + shift;
    if (pos - prev < 2 || pos > ceiling) pos = target(k);
    out.push(pos);
  }
  out.push(length - 1);
  return out;
}

/** Walls among side-by-side pairs off the line; shortcut pairs (far apart on it) weigh 3 vs 1. */
function chooseWalls(
  size: number,
  solution: readonly number[],
  count: number,
  random: () => number,
): Wall[] {
  const total = size * size;
  const at = Array.from<number>({ length: total });
  solution.forEach((s, i) => (at[s] = i));
  const pool: { wall: Wall; weight: number }[] = [];
  for (let a = 0; a < total; a++) {
    for (const b of [a + 1, a + size]) {
      if (!isNeighbour(size, a, b)) continue;
      const gap = Math.abs(at[a] - at[b]);
      if (gap === 1) continue;
      pool.push({ wall: [a, b], weight: gap >= 5 ? 3 : 1 });
    }
  }
  const walls: Wall[] = [];
  while (walls.length < count && pool.length > 0) {
    const sum = pool.reduce((s, p) => s + p.weight, 0);
    let x = random() * sum;
    let i = 0;
    while (i < pool.length - 1 && x >= pool[i].weight) x -= pool[i++].weight;
    walls.push(pool[i].wall);
    pool.splice(i, 1);
  }
  return walls.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

/** A puzzle of the level; `stats` (optional) counts the line search's restarts and fallbacks. */
export function generateTrail(
  level: TrailLevel,
  random: () => number = Math.random,
  stats?: TrailGeneratorStats,
): TrailPuzzle {
  const { size, numbers, walls } = TRAIL_SPECS[level];
  const solution = randomFullLine(size, random, stats);
  const clues = cluePositions(solution.length, numbers, random).map((p) => solution[p]);
  return { level, size, clues, walls: chooseWalls(size, solution, walls, random), solution };
}

// ---------------------------------------------------------------------------------------------
// Show me (solver)

/** Budget of one Show me search (all prefixes together): search nodes and milliseconds,
 *  whichever runs out first (20,000 nodes take ~20 ms in desktop Node, more on a slow phone). */
const SHOW_ME_NODE_BUDGET = 20_000;
const SHOW_ME_TIME_BUDGET_MS = 30;

type Board = {
  size: number;
  total: number;
  /** Side-by-side squares without a wall between them. */
  adj: readonly (readonly number[])[];
  /** 0 = no number, else the number (1..N). */
  numberOf: Uint8Array;
  end: number;
  numbers: number;
};

const boards = new WeakMap<TrailPuzzle, Board>();
function boardOf(puzzle: TrailPuzzle): Board {
  let board = boards.get(puzzle);
  if (!board) {
    const { size, clues } = puzzle;
    const total = size * size;
    const numberOf = new Uint8Array(total);
    clues.forEach((s, k) => (numberOf[s] = k + 1));
    const adj = Array.from({ length: total }, (_, s) =>
      gridNeighbours(size, s).filter((t) => !hasWall(puzzle, s, t)),
    );
    board = { size, total, adj, numberOf, end: clues[clues.length - 1], numbers: clues.length };
    boards.set(puzzle, board);
  }
  return board;
}

/**
 * Cheap necessary checks that the line ending on `cur` (with `left` empty squares) can still be
 * finished: the end number is still empty, the empty squares stay reachable from `cur`, every
 * empty square except the end has two ways in (one for the end), and the square colours of the
 * grid still allow an alternating rest that finishes on the end number.
 */
function restOk(board: Board, used: Uint8Array, cur: number, left: number): boolean {
  if (left === 0) return true;
  const { size, total, adj, end } = board;
  if (used[end]) return false;
  const colour = (s: number) => (Math.floor(s / size) + (s % size)) & 1;
  if (colour(end) !== (colour(cur) ^ (left & 1))) return false;
  let opposite = 0;
  for (let s = 0; s < total; s++) {
    if (used[s]) continue;
    if (colour(s) !== colour(cur)) opposite++;
    let degree = 0;
    for (const t of adj[s]) if (!used[t] || t === cur) degree++;
    if (degree < (s === end ? 1 : 2)) return false;
  }
  if (opposite !== Math.ceil(left / 2)) return false;
  const seen = new Uint8Array(total);
  const stack = [cur];
  seen[cur] = 1;
  let reached = 0;
  while (stack.length > 0) {
    const s = stack.pop() as number;
    for (const t of adj[s]) {
      if (!used[t] && !seen[t]) {
        seen[t] = 1;
        reached++;
        stack.push(t);
      }
    }
  }
  return reached === left;
}

type Budget = { nodes: number; limit: number; deadline: number };

/**
 * Depth-first completion of `path` (already legal) to a full valid line. Returns the squares to
 * add, null when there is none, or 'budget' when the node budget ran out first.
 */
function complete(
  board: Board,
  path: number[],
  used: Uint8Array,
  nextNumber: number,
  budget: Budget,
): number[] | null | 'budget' {
  const { total, adj, numberOf, numbers } = board;
  const start = path.length;
  let outOfBudget = false;
  const dfs = (next: number): boolean => {
    if (path.length === total) return true;
    if (
      ++budget.nodes > budget.limit ||
      ((budget.nodes & 255) === 0 && performance.now() > budget.deadline)
    ) {
      outOfBudget = true;
      return false;
    }
    const cur = path[path.length - 1];
    const left = total - path.length; // empty squares before this step
    const moves: { t: number; onward: number }[] = [];
    for (const t of adj[cur]) {
      if (used[t]) continue;
      const k = numberOf[t];
      if (k !== 0 && (k !== next || (k === numbers && left !== 1))) continue;
      let onward = 0;
      for (const u of adj[t]) if (!used[u]) onward++;
      moves.push({ t, onward });
    }
    moves.sort((x, y) => x.onward - y.onward); // Warnsdorff: tight squares first
    for (const { t } of moves) {
      used[t] = 1;
      path.push(t);
      if (restOk(board, used, t, left - 1) && dfs(numberOf[t] === 0 ? next : next + 1)) {
        return true;
      }
      path.pop();
      used[t] = 0;
      if (outOfBudget) return false;
    }
    return false;
  };
  if (dfs(nextNumber)) return path.splice(start);
  return outOfBudget ? 'budget' : null;
}

/** The longest start of `line` that follows the rules (at least the "1" square). */
function legalPrefix(puzzle: TrailPuzzle, line: readonly number[]): number[] {
  const path = [puzzle.clues[0]];
  if (line.length === 0 || line[0] !== puzzle.clues[0]) return path;
  for (let i = 1; i < line.length && canStep(puzzle, path, line[i]); i++) path.push(line[i]);
  return path;
}

/**
 * A full valid line that starts with `line` (which must follow the rules), or null when there is
 * none or the node budget runs out. For tests and checks; the screen uses showMe.
 */
export function solveTrail(
  puzzle: TrailPuzzle,
  line: readonly number[],
  maxNodes = 5_000_000,
): number[] | null {
  const board = boardOf(puzzle);
  const path = legalPrefix(puzzle, line);
  if (line.length > 0 && (line[0] !== puzzle.clues[0] || path.length !== line.length)) return null;
  const used = new Uint8Array(board.total);
  let next = 1;
  for (const s of path) {
    used[s] = 1;
    if (board.numberOf[s] !== 0) next++;
  }
  const cur = path[path.length - 1];
  if (!restOk(board, used, cur, board.total - path.length)) return null;
  const rest = complete(board, path, used, next, {
    nodes: 0,
    limit: maxNodes,
    deadline: Infinity,
  });
  return Array.isArray(rest) ? [...path, ...rest] : null;
}

/** showMe plus whether the node budget ran out (then the generated line was the fallback). */
export function showMeSearch(
  puzzle: TrailPuzzle,
  line: readonly number[],
  maxNodes = SHOW_ME_NODE_BUDGET,
  maxMs = SHOW_ME_TIME_BUDGET_MS,
): { keep: number; next: number | null; budgetHit: boolean } {
  const board = boardOf(puzzle);
  const { solution } = puzzle;
  const path = legalPrefix(puzzle, line);
  if (path.length === board.total) return { keep: path.length, next: null, budgetHit: false };
  // Any start of the generated line can be finished along it: only longer prefixes need a search.
  let matched = 1;
  while (matched < path.length && path[matched] === solution[matched]) matched++;
  const used = new Uint8Array(board.total);
  const reachedAt: number[] = []; // numbers reached after each prefix length
  let next = 1;
  for (const s of path) {
    used[s] = 1;
    if (board.numberOf[s] !== 0) next++;
    reachedAt.push(next);
  }
  const budget: Budget = { nodes: 0, limit: maxNodes, deadline: performance.now() + maxMs };
  let budgetHit = false;
  for (let keep = path.length; keep > matched; keep--) {
    const prefix = path.slice(0, keep);
    const cur = prefix[keep - 1];
    if (!budgetHit && restOk(board, used, cur, board.total - keep)) {
      const rest = complete(board, prefix, used, reachedAt[keep - 1], budget);
      if (Array.isArray(rest)) return { keep, next: rest[0], budgetHit };
      if (rest === 'budget') budgetHit = true;
    }
    used[cur] = 0; // shorten by one square
  }
  return { keep: matched, next: solution[matched], budgetHit };
}

/** Show me: keep = how many squares of `line` stay (>= 1: the "1" square always stays),
 *  next = the square to glow (a step from line[keep-1] that still leads to a full board);
 *  null when the kept line is already solved. */
export function showMe(
  puzzle: TrailPuzzle,
  line: readonly number[],
): { keep: number; next: number | null } {
  const { keep, next } = showMeSearch(puzzle, line);
  return { keep, next };
}
