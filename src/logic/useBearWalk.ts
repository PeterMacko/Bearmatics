import { useEffect, useRef, useState } from 'react';
import { sameCell, type Cell } from '../cell';
import { encodeArrows, walkArrows, type Arrow, type BearPuzzle } from './bearPath';

/** How a wrong walk ended (null while there is no result on screen). */
export type WalkOutcome = 'bumped' | 'stone' | 'missed' | null;
/** One step of the walk on screen (scope 4: about 0.4 s per arrow). */
export const STEP_MS = 400;
/**
 * After a wrong walk the bear waits this long, then goes back to the start. Input is open again
 * as soon as the result shows (QA271-01): a new arrow, Remove, Go or Show me sends the bear
 * back at once and cancels this wait.
 */
export const BACK_MS = 700;
/** Go to the bear's first step. */
export const WALK_START_MS = 150;

/** What one Go needs from the lesson (taken at the time of the press). */
type WalkCallbacks = {
  /** Go was pressed (synchronously, in the gesture: sound may start). */
  onGo: () => void;
  /** The walk ended: the planned arrows as the session answer. */
  onWalked: (answer: string) => void;
  /** Soft step sound, once per cell. */
  onStep: () => void;
};

/**
 * The bear's walk on the board (SCRUM-262): where the bear is, the slot it is on, the bump at an
 * edge or stone, the paw dots and the outcome of a wrong walk, and the timers that play it.
 * Mount the caller with a new `key` per puzzle (the bear starts on `puzzle.bear`).
 */
export function useBearWalk(puzzle: BearPuzzle) {
  const [bearAt, setBearAt] = useState<Cell>(puzzle.bear);
  const [walking, setWalking] = useState(false);
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [bumped, setBumped] = useState<Arrow | null>(null);
  const [paws, setPaws] = useState<readonly Cell[]>([]);
  const [outcome, setOutcome] = useState<WalkOutcome>(null);
  /** The bear jumps (no slide) back to the start: a new walk starts right after. */
  const [snap, setSnap] = useState(false);
  const walkingRef = useRef(false);
  const timers = useRef<number[]>([]);
  /** The pending walk back to the start after a wrong walk (null when none). */
  const backTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer);
    },
    [],
  );
  const later = (run: () => void, ms: number) => {
    const timer = window.setTimeout(run, ms);
    timers.current.push(timer);
    return timer;
  };
  /** Ends a pending walk back now: the bear is on the start before anything new happens. */
  const backToStart = (jump: boolean) => {
    if (backTimer.current === null) return;
    window.clearTimeout(backTimer.current);
    backTimer.current = null;
    setSnap(jump);
    setBearAt(puzzle.bear);
    setBumped(null);
  };
  /** The plan changes: the bear is back on the start and the last result goes. */
  const clear = () => {
    backToStart(false);
    setPaws([]);
    setOutcome(null);
  };

  /** Schedules one move per cell; returns when the last one is done. */
  const scheduleSteps = (steps: readonly Cell[], onStep: () => void) => {
    steps.forEach((cell, i) =>
      later(
        () => {
          setActiveSlot(i);
          setSnap(false);
          setBearAt(cell);
          onStep();
        },
        STEP_MS * i + WALK_START_MS,
      ),
    );
    return STEP_MS * steps.length + WALK_START_MS;
  };
  /** A wrong walk: paw dots and the reason show, input opens, the bear goes back after a while. */
  const showWrong = (steps: readonly Cell[], result: Exclude<WalkOutcome, null>) => {
    setPaws(steps);
    setOutcome(result);
    // Input opens with the result; the bear walks back meanwhile (or at once on new input).
    walkingRef.current = false;
    setWalking(false);
    backTimer.current = later(() => {
      backTimer.current = null;
      setBearAt(puzzle.bear);
      setBumped(null);
    }, BACK_MS);
  };

  /** Walks the planned arrows (ignored while a walk runs). */
  const go = (arrows: readonly Arrow[], { onGo, onWalked, onStep }: WalkCallbacks) => {
    if (walkingRef.current) return;
    walkingRef.current = true;
    backToStart(true);
    onGo();
    const planned = [...arrows];
    const walk = walkArrows(puzzle.bear, planned, puzzle.stones);
    const right = !walk.bumped && sameCell(walk.end, puzzle.honey);
    setWalking(true);
    setPaws([]);
    setOutcome(null);
    const finish = () => {
      setActiveSlot(null);
      onWalked(encodeArrows(planned));
      if (!right) {
        showWrong(walk.steps, walk.stone ? 'stone' : walk.bumped ? 'bumped' : 'missed');
        return;
      }
      walkingRef.current = false;
      setWalking(false);
    };
    const after = scheduleSteps(walk.steps, onStep);
    if (walk.bumped)
      later(() => {
        setActiveSlot(walk.steps.length);
        setBumped(planned[walk.steps.length]);
      }, after);
    later(finish, after + (walk.bumped ? STEP_MS : 0));
  };

  return { bearAt, walking, activeSlot, bumped, paws, outcome, snap, go, backToStart, clear };
}
