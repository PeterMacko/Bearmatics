// SCRUM-417: Number trail (Logic engine levels 9-12), as App runs it. Like Pexeso, two hooks:
// useTrailState sits with the other games' states (the shell needs the running lesson early),
// useTrailLesson after the sound and run pieces it starts with. One puzzle per lesson.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { demoSeen } from '../demoSeen';
import { fill, type Copy } from '../i18n';
import type { LessonKind, RunningLesson } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import type { LessonProgress } from '../session';
import { generateTrail, isSolved, showMe, type TrailLevel, type TrailPuzzle } from './numberTrail';
import NumberTrailView from './NumberTrailView';
import { startLine, TRAIL_LESSON_SIZE, trailPoints, type Line } from './trailBoard';

/** How long the solved board (glowing line, happy bear) shows before the summary. */
export const TRAIL_SOLVED_MS = 1600;

/** The puzzle on screen and the child's line. */
export type TrailGame = {
  puzzle: TrailPuzzle;
  line: Line;
  /** Next step was pressed at least once (lower points). */
  helped: boolean;
  /** The square Next step made glow (until the line changes). */
  hint: number | null;
  /** Next step presses so far: each press says the glowing square again (review I3). */
  asked: number;
  /** The line covers the board (solved); `done` follows after TRAIL_SOLVED_MS. */
  solved: boolean;
  done: boolean;
};

/** The game as the shell sees a lesson: progress = squares on the line; points at the end. */
export function trailProgress(game: TrailGame): LessonProgress {
  const squares = game.puzzle.size * game.puzzle.size;
  const size = TRAIL_LESSON_SIZE[game.puzzle.level];
  return {
    exercises: Array.from({ length: squares }, (_, i) => i),
    // The progress bar: squares on the line after the "1" (solved: all of them).
    index: game.line.length - 1,
    // Known at solve time: the lesson is saved then (review M1), the summary follows later.
    firstTry: game.solved ? trailPoints(size, game.helped) : 0,
    attempts: game.solved ? 1 : 0,
    solved: game.solved,
    done: game.done,
    feedback: game.solved && !game.done ? 'correct' : 'ready',
    reviewing: false,
  };
}

export function useTrailState() {
  const [game, setGameState] = useState<TrailGame | null>(null);
  const gameRef = useRef<TrailGame | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const running = useMemo<RunningLesson | null>(
    () =>
      game && {
        progress: trailProgress(game),
        summaryFocus: { preventScroll: true },
        // Solved counts as finished for saving at once, as Pexeso's last pair (review M1).
        finished: game.solved,
      },
    [game],
  );
  const setGame = (next: TrailGame | null) => {
    gameRef.current = next;
    setGameState(next);
  };
  /** The latest game: two pointer moves in one batch (before a render) still see each other. */
  const latest = useCallback(() => gameRef.current, []);
  const clearTimer = () => {
    window.clearTimeout(timer.current);
    timer.current = 0;
  };
  /** Solved: the summary follows after the solved moment. */
  const finishLater = () => {
    clearTimer();
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      const current = gameRef.current;
      if (current?.solved) setGame({ ...current, done: true });
    }, TRAIL_SOLVED_MS);
  };
  /** Leaving the lesson: no game, no timer (no points: nothing was saved). */
  const end = () => {
    clearTimer();
    setGame(null);
  };
  return { running, end, game, latest, setGame, clearTimer, finishLater };
}

export type TrailState = ReturnType<typeof useTrailState>;

export function useTrailLesson(
  state: TrailState,
  {
    t,
    signedIn,
    keysActive,
    lessonRun,
    onAgain,
  }: {
    t: Copy;
    signedIn: boolean;
    /** False while a dialog is open: no lesson keys then. */
    keysActive: boolean;
    lessonRun: LessonRun;
    /** Play again: the Logic course's start. */
    onAgain: () => void;
  },
) {
  const { game, latest, setGame, clearTimer, finishLater } = state;
  const { activateSound, presentation, freshRun, beginRun } = lessonRun;
  const { demoRun, showDemo, hideDemo, demoDone } = lessonRun;
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** A new puzzle (menu, Play again, Bear picks): one per lesson, size 5 or 10 (its points). */
  const start = (level: TrailLevel, bearPicks: boolean) => {
    clearTimer();
    freshRun();
    beginRun(TRAIL_LESSON_SIZE[level], { course: 'logic', level }, bearPicks);
    if (demoSeen('number-trail')) hideDemo();
    else showDemo();
    const puzzle = generateTrail(level);
    setGame({
      puzzle,
      line: startLine(puzzle),
      helped: false,
      hint: null,
      asked: 0,
      solved: false,
      done: false,
    });
  };
  /** The child's line changed (drawing, keys, Start again): the hint goes, a full board solves. */
  const changeLine = (line: Line) => {
    const before = latest();
    if (!before || before.solved || line === before.line) return;
    void activateSound();
    const solved = isSolved(before.puzzle, line);
    setGame({ ...before, line, hint: null, solved });
    if (solved) finishLater();
  };
  /** Next step: the wrong part of the line goes, the next right square glows; fewer points. */
  const nextStep = () => {
    const before = latest();
    if (!before || before.solved) return;
    void activateSound();
    const { keep, next } = showMe(before.puzzle, before.line);
    const line = keep < before.line.length ? before.line.slice(0, keep) : before.line;
    setGame({ ...before, line, hint: next, helped: true, asked: before.asked + 1 });
  };
  // A new puzzle is a new screen: it starts at the top with focus on its heading.
  useEffect(() => {
    if (!latest()) return;
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [presentation, latest]);

  const kind: LessonKind | null =
    game && state.running
      ? {
          ...state.running,
          // A drawn line is unsent work (the leave question).
          hasWork: !game.solved && game.line.length > 1,
          summaryLines: (
            <>
              <p className="completed-total trail-summary-done">{t.trail.solved}</p>
              {signedIn && game.helped && (
                <p className="first-try trail-helped">{t.trail.helped}</p>
              )}
            </>
          ),
          timeCopy: { ...t.lessonTime, line: t.trail.timeLine, spoken: t.trail.timeSpoken },
          onAgain,
          practice: () => (
            <NumberTrailView
              key={presentation}
              t={t}
              game={game}
              demoRun={demoRun}
              keysActive={keysActive}
              headingRef={headingRef}
              latestLine={() => latest()?.line ?? game.line}
              onLine={changeLine}
              onNextStep={nextStep}
              onShowMe={showDemo}
              onDemoDone={demoDone('number-trail')}
            />
          ),
        }
      : null;

  return { kind, start };
}

/** "5 of 16 squares" / "5 z 16 políčok" (the live progress text; review I7: a fixed word). */
export const trailCount = (t: Copy, n: number, total: number) =>
  fill(t.trail.progress, { n, total });
