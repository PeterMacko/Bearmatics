// SCRUM-299: Logic Levels 3-5 "What comes next?" picture patterns, as App runs it (SCRUM-335
// RF-01). The session is needed early (the shell's running lesson), the lesson's screen needs
// the sound and run pieces that come later: usePatternState sits where the state sat in App,
// usePatternLesson after the Logic start (no effects in either).
import { useState, type RefObject } from 'react';
import type { Copy } from '../i18n';
import { lessonStatus } from '../lesson/lessonText';
import type { LessonKind, RunningLesson } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import { advance, createSession, currentExercise, submitAnswer, type Session } from '../session';
import PatternPracticeView from './PatternPracticeView';
import {
  checkPattern,
  generatePatternSession,
  type PatternLevel,
  type PatternRow,
} from './patterns';

export function usePatternState() {
  const [session, setSession] = useState<Session<PatternRow> | null>(null);
  /** A new lesson's rows (the Logic start runs the shared prologue first). */
  const begin = (level: PatternLevel, size: number) =>
    setSession(createSession(generatePatternSession(level, size)));
  /** Leaving the lesson. */
  const end = () => setSession(null);
  const running: RunningLesson | null = session && { progress: session };
  return { running, end, session, setSession, begin };
}

export type PatternState = ReturnType<typeof usePatternState>;

export function usePatternLesson(
  { session, setSession }: PatternState,
  {
    t,
    nextRef,
    lessonRun,
    onAgain,
  }: {
    t: Copy;
    nextRef: RefObject<HTMLButtonElement | null>;
    lessonRun: LessonRun;
    /** Play again: the Logic course's start. */
    onAgain: () => void;
  },
) {
  const { activateSound, presentation, showNext, demoRun, showDemo, demoDone } = lessonRun;
  const row = session ? currentExercise(session) : undefined;
  const choose = (key: string) => {
    void activateSound();
    setSession((previous) => previous && submitAnswer(previous, key, checkPattern));
  };
  const next = () => {
    showNext();
    setSession((previous) => previous && advance(previous));
  };

  const kind: LessonKind | null = session
    ? {
        progress: session,
        hasWork: false,
        trail: t.logicTrail,
        eyebrow: t.logicTrail,
        onAgain,
        practice: () =>
          row && (
            <PatternPracticeView
              key={presentation}
              t={t}
              row={row}
              status={lessonStatus(t, session, t.exercise)}
              demoRun={demoRun}
              nextRef={nextRef}
              onChoose={choose}
              onNext={next}
              onShowMe={showDemo}
              onDemoDone={demoDone('patterns')}
            />
          ),
      }
    : null;

  return { kind };
}
