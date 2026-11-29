// SCRUM-262 / SCRUM-289: Logic Levels 1-2, the bear's path to the honey (Level 2 around the
// stones), as App runs it (SCRUM-335 RF-01). The session is needed early (the shell's running
// lesson), the lesson's screen needs the sound and run pieces that come later: useBearPathState
// sits where the state sat in App, useBearPathLesson after the Logic start (no effects in either).
import { useState, type RefObject } from 'react';
import { demoSeen } from '../demoSeen';
import type { Copy } from '../i18n';
import { lessonStatus } from '../lesson/lessonText';
import type { LessonKind, RunningLesson } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import {
  advance,
  clearFeedback,
  createSession,
  currentExercise,
  submitAnswer,
  type Session,
} from '../session';
import {
  ARROW_LIMIT,
  bearChecker,
  generateBearSession,
  generateStoneSession,
  type Arrow,
  type BearPuzzle,
  type LogicLevel,
} from './bearPath';
import LogicPracticeView from './LogicPracticeView';

/** The lesson keeps the level it started with; the planned arrows are unsent work. */
export function useBearPathState() {
  const [level, setLevel] = useState<LogicLevel>(1);
  const [session, setSession] = useState<Session<BearPuzzle> | null>(null);
  const [arrows, setArrows] = useState<Arrow[]>([]);
  /** No arrows planned (every lesson start and every way out). */
  const clearPlan = () => setArrows([]);
  /** Leaving the lesson: no session, no arrows. */
  const end = () => {
    setSession(null);
    clearPlan();
  };
  const running: RunningLesson | null = session && { progress: session };
  return { running, end, level, setLevel, session, setSession, arrows, setArrows, clearPlan };
}

export type BearPathState = ReturnType<typeof useBearPathState>;

export function useBearPathLesson(
  { level, setLevel, session, setSession, arrows, setArrows, clearPlan }: BearPathState,
  {
    t,
    keysActive,
    nextRef,
    lessonRun,
    play,
    onAgain,
  }: {
    t: Copy;
    /** The arrow keys plan the path (not while a window is open). */
    keysActive: boolean;
    nextRef: RefObject<HTMLButtonElement | null>;
    lessonRun: LessonRun;
    /** A game cue (useFeedbackAudio's; follows Mute). */
    play: (cue: 'step') => void;
    /** Play again: the Logic course's start. */
    onAgain: () => void;
  },
) {
  const { activateSound, presentation, freshRun, beginRun, showNext } = lessonRun;
  const { demoRun, showDemo, hideDemo, demoDone } = lessonRun;
  const puzzle = session ? currentExercise(session) : undefined;
  /**
   * A new lesson: the shared prologue, no arrows planned, the picture demo until it has been seen
   * to the end once on this device (SCRUM-289), then the puzzles.
   */
  const start = (lessonLevel: LogicLevel, size: number, bearPicks: boolean) => {
    freshRun();
    beginRun(size, { course: 'logic', level: lessonLevel }, bearPicks);
    clearPlan();
    if (demoSeen('bear-path')) hideDemo();
    else showDemo();
    setLevel(lessonLevel);
    setSession(
      createSession(lessonLevel === 2 ? generateStoneSession(size) : generateBearSession(size)),
    );
  };
  const next = () => {
    showNext();
    setArrows([]);
    setSession((previous) => previous && advance(previous));
  };

  const kind: LessonKind | null = session
    ? {
        progress: session,
        // Planned arrows are unsent work.
        hasWork: arrows.length > 0,
        trail: t.logicTrail,
        eyebrow: t.logicTrail,
        onAgain,
        practice: () =>
          puzzle && (
            <LogicPracticeView
              key={presentation}
              t={t}
              puzzle={puzzle}
              level={level}
              maxArrows={ARROW_LIMIT[level]}
              first={session.index === 0 && !session.reviewing}
              status={lessonStatus(t, session, t.exercise)}
              arrows={arrows}
              keysActive={keysActive}
              demoRun={demoRun}
              nextRef={nextRef}
              onArrowsChange={(planned) => {
                setArrows(planned);
                setSession((previous) => previous && clearFeedback(previous));
              }}
              onGo={() => void activateSound()}
              onWalked={(walked) =>
                setSession(
                  (previous) => previous && submitAnswer(previous, walked, bearChecker(level)),
                )
              }
              onNext={next}
              onShowMe={showDemo}
              onDemoDone={demoDone('bear-path')}
              onStep={() => play('step')}
            />
          ),
      }
    : null;

  return { kind, start };
}
