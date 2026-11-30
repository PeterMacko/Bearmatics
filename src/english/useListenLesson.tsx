// English Levels 1-2, listen and choose, as App runs it (SCRUM-335 RF-01 part 2). Two hooks, as
// for the other games: useListenState holds only state (its place in App is free),
// useListenLesson sits where the listen focus and word preload effects sat in App.
import { useEffect, useRef, useState, type RefObject } from 'react';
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
import EnglishPracticeView from './EnglishPracticeView';
import { checkWord, generateWordSession, type WordQuestion } from './listen';
import type { WordSound } from './wordPlayer';
import type { ListenLevel } from './words';

/** The lesson and the word chosen (unsent work). */
export function useListenState() {
  const [session, setSession] = useState<Session<WordQuestion> | null>(null);
  const [choice, setChoice] = useState('');
  const running: RunningLesson | null = session && { progress: session };
  /** Leaving the lesson: no session, nothing chosen. */
  const end = () => {
    setSession(null);
    setChoice('');
  };
  return { running, end, session, setSession, choice, setChoice };
}

export type ListenState = ReturnType<typeof useListenState>;

export function useListenLesson(
  { session, setSession, choice, setChoice }: ListenState,
  {
    t,
    words,
    nextRef,
    lessonRun,
    onAgain,
  }: {
    t: Copy;
    /** App's, shared with write and Word search. */
    words: WordSound;
    nextRef: RefObject<HTMLButtonElement | null>;
    lessonRun: LessonRun;
    /** Play again: the English course's start. */
    onAgain: () => void;
  },
) {
  const { activateSound, freshRun, beginRun } = lessonRun;
  const speakerRef = useRef<HTMLButtonElement>(null);
  const question = session ? currentExercise(session) : undefined;
  useEffect(() => {
    if (!session || session.done) return; // the summary effect (App)
    if (session.solved) nextRef.current?.focus();
    else speakerRef.current?.focus();
    // Same rule as maths: move focus only on a new question, solved or done.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- intentional partial dependencies (see above)
  }, [question, session?.solved, session?.done]);
  useEffect(() => {
    if (!session || !question) return;
    // Warm the cache for this question's buttons and the next target.
    const following = session.exercises[session.index + 1];
    words.preload([...question.options, ...(following ? following.options : [])]);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- preload once per question
  }, [question]);
  /** A new lesson; the Start tap is the gesture that lets the first word play straight away. */
  const start = (level: ListenLevel, size: number, bearPicks: boolean) => {
    beginRun(size, { course: 'english', level }, bearPicks);
    freshRun();
    setChoice('');
    const created = createSession(generateWordSession(level, size));
    setSession(created);
    words.play({ kind: 'speaker' }, created.exercises[0].target);
  };
  const choose = (word: string) => {
    if (!session || session.solved) return;
    words.play({ kind: 'word', word }, word);
    setChoice(word);
    setSession((previous) => previous && clearFeedback(previous));
  };
  const check = () => {
    void activateSound();
    setSession((previous) => previous && submitAnswer(previous, choice, checkWord));
  };
  const next = () => {
    if (!session) return;
    void activateSound();
    const following = advance(session);
    setSession(following);
    setChoice('');
    words.playFollowing(following);
  };

  const kind: LessonKind | null = session
    ? {
        progress: session,
        hasWork: !!choice.trim(),
        trail: t.englishTrail,
        eyebrow: t.englishTrail,
        finishedLabel: t.englishFinished,
        onAgain,
        practice: () =>
          question && (
            <EnglishPracticeView
              t={t}
              question={question}
              status={lessonStatus(t, session, 'word')}
              choice={choice}
              playing={words.playing}
              playFailed={words.failed}
              speakerRef={speakerRef}
              nextRef={nextRef}
              onReplay={() => words.play({ kind: 'speaker' }, question.target)}
              onRetryPlay={() => void words.retry()}
              onChoose={choose}
              onCheck={check}
              onNext={next}
            />
          ),
      }
    : null;

  return { kind, start };
}
