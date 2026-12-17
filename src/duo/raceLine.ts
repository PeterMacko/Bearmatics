// SCRUM-448: the race's puzzle and line on this device. The server sends the puzzle without its
// solution (`TrailPuzzleView`); the one-player board and rules take a `TrailPuzzle`, adapted here
// in one place. The unfinished line is kept per tab (sessionStorage), keyed by room code + go
// time, so a reload or a short drop comes back to it; it is restored only while it is still a
// valid partial line of this very puzzle (the trail rules), else the line starts again.
import type { TrailPuzzleView, TrailSnapshot } from '../../shared/roomsProtocol';
import { canStep, type TrailLevel, type TrailPuzzle } from '../logic/numberTrail';
import { startLine, type Line } from '../logic/trailBoard';

/** sessionStorage: `{ key, line }` of this tab's unfinished race line. */
export const RACE_LINE_KEY = 'bearmatics-race-line';

/** The server's puzzle as the board's puzzle (no rule change). */
export function toTrailPuzzle(level: TrailLevel, view: TrailPuzzleView): TrailPuzzle {
  return {
    level,
    size: view.size,
    clues: view.clues,
    walls: view.walls.map(([a, b]) => [a, b] as const),
    // Never sent (no device may know an answer before it draws one); nothing on the race
    // screen reads it (no Next step, no Show me).
    solution: [],
  };
}

/** The round a line belongs to: room code + the server's go time. */
export const roundKey = (room: Pick<TrailSnapshot, 'code' | 'goAt'>) =>
  room.goAt === null ? null : `${room.code}:${room.goAt}`;

/** Whether `line` is a line the child could have drawn on `puzzle` (starts on 1, legal steps). */
export function isPartialLine(puzzle: TrailPuzzle, line: unknown): line is number[] {
  if (!Array.isArray(line) || line.length < 1 || line[0] !== puzzle.clues[0]) return false;
  for (let i = 1; i < line.length; i++)
    if (!Number.isInteger(line[i]) || !canStep(puzzle, line.slice(0, i), line[i] as number))
      return false;
  return true;
}

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function storeRaceLine(key: string, line: Line) {
  try {
    storage()?.setItem(RACE_LINE_KEY, JSON.stringify({ key, line }));
  } catch {
    // blocked storage: a reload starts the line again
  }
}

export function clearRaceLine() {
  try {
    storage()?.removeItem(RACE_LINE_KEY);
  } catch {
    // nothing stored
  }
}

/** This round's stored line when it is still valid on the puzzle; else the start line. */
export function restoreRaceLine(key: string, puzzle: TrailPuzzle): Line {
  try {
    const raw = storage()?.getItem(RACE_LINE_KEY);
    if (raw) {
      const o = JSON.parse(raw) as { key?: unknown; line?: unknown };
      if (o.key === key && isPartialLine(puzzle, o.line)) return o.line;
    }
  } catch {
    // junk or blocked storage: start again
  }
  return startLine(puzzle);
}
