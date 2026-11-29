// SCRUM-262 / SCRUM-289: Logic Levels 1-2, the bear's path to the honey (Level 2 around the
// stones), as App runs it (SCRUM-335 RF-01). The session is needed early (the shell's running
// lesson), the lesson's screen needs the sound and run pieces that come later: useBearPathState
// sits where the state sat in App, useBearPathLesson after the Logic start (no effects in either).
import { useState, type RefObject } from 'react';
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
  /** A new lesson's puzzles (the Logic start runs the shared prologue first). */
  const begin = (lessonLevel: LogicLevel, size: number) => {
    setLevel(lessonLevel);
    setSession(
      createSession(lessonLevel === 2 ? generateStoneSession(size) : generateBearSession(size)),
    );
  };
  /** No arrows planned (every lesson start and every way out). */
  const clearPlan = () => setArrows([]);
  /** Leaving the lesson. */
  const end = () => setSession(null);
  const running: RunningLesson | null = session && { progress: session };
  return { running, end, level, session, setSession, arrows, setArrows, begin, clearPlan };
}

export type BearPathState = ReturnType<typeof useBearPathState>;

export function useBearPathLesson(
  { level, session, setSession, arrows, setArrows }: BearPathState,
  {
    t,
    keysActive,
    nextRef,
    lessonRun,
    playStep,
    onAgain,
  }: {
    t: Copy;
    /** The arrow keys plan the path (not while a window is open). */
    keysActive: boolean;
    nextRef: RefObject<HTMLButtonElement | null>;
    lessonRun: LessonRun;
    playStep: () => void;
    /** Play again: the Logic course's start. */
    onAgain: () => void;
  },
) {
  const { activateSound, presentation, showNext, demoRun, showDemo, demoDone } = lessonRun;
  const puzzle = session ? currentExercise(session) : undefined;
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
              onStep={playStep}
            />
          ),
      }
    : null;

  return { kind };
}
