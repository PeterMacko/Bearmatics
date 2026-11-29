// English Level 3, listen and write, as App runs it (SCRUM-335 RF-01 part 2). Two hooks, as for
// the other games: useWriteState holds the state and the on-screen keyboard hook (whose effect
// stays App's first, where it was), useWriteLesson sits where the write focus effect sat in App.
import { useEffect, useRef, useState } from 'react';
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
import EnglishWriteView from './EnglishWriteView';
import { playFollowing, type PlaySource } from './playSource';
import { useKeyboardViewport } from './useKeyboardViewport';
import type { useWordPlayer } from './wordPlayer';
import { checkWritten, generateWriteSession, writePrompt, type WriteQuestion } from './write';

/** The lesson, the text written (unsent work), its prompt, the wrong word shown, the keyboard. */
export function useWriteState() {
  const [session, setSession] = useState<Session<WriteQuestion> | null>(null);
  const [written, setWritten] = useState('');
  const [note, setNote] = useState<'empty' | 'letters' | null>(null);
  const [wrongAnswer, setWrongAnswer] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const keyboard = useKeyboardViewport(inputRef, !!session && !session.done);
  const running: RunningLesson | null = session && { progress: session };
  /** Leaving the lesson: no session, nothing written. */
  const end = () => {
    setSession(null);
    setWritten('');
    setNote(null);
    setWrongAnswer(null);
  };
  return {
    running,
    end,
    session,
    setSession,
    written,
    setWritten,
    note,
    setNote,
    wrongAnswer,
    setWrongAnswer,
    inputRef,
    keyboard,
  };
}

export type WriteState = ReturnType<typeof useWriteState>;

export function useWriteLesson(
  state: WriteState,
  {
    t,
    words,
    playSource,
    setPlaySource,
    lessonRun,
    onAgain,
  }: {
    t: Copy;
    words: ReturnType<typeof useWordPlayer>;
    /** What started the current sound (App's, shared with listen and Word search). */
    playSource: PlaySource | null;
    setPlaySource: (source: PlaySource) => void;
    lessonRun: LessonRun;
    /** Play again: the English course's start. */
    onAgain: () => void;
  },
) {
  const { session, setSession, written, setWritten, note, setNote } = state;
  const { wrongAnswer, setWrongAnswer, inputRef, keyboard } = state;
  const { activateSound, freshRun, beginRun } = lessonRun;
  const speakerRef = useRef<HTMLButtonElement>(null);
  const question = session ? currentExercise(session) : undefined;
  useEffect(() => {
    // The input keeps focus through the question (Enter checks, then Enter goes on), so an open
    // on-screen keyboard stays open between words. The summary effect (App) covers done.
    if (session && !session.done) inputRef.current?.focus({ preventScroll: true });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- move focus per question only
  }, [question, session?.done]);
  /** A new lesson; the Start tap is the gesture that lets the first word play straight away. */
  const start = (size: number, bearPicks: boolean) => {
    beginRun(size, { course: 'english', level: 3 }, bearPicks);
    freshRun({ keepPresentation: true });
    setWritten('');
    setNote(null);
    setWrongAnswer(null);
    const created = createSession(generateWriteSession(size));
    setSession(created);
    setPlaySource({ kind: 'speaker' });
    void words.play(created.exercises[0].target);
  };
  const check = () => {
    if (!session || session.solved) return;
    void activateSound();
    const prompt = writePrompt(written);
    setNote(prompt);
    if (prompt) return; // empty or not letters: a gentle prompt, not a try
    const checked = submitAnswer(session, written, checkWritten);
    setSession(checked);
    // Wrong: the word is shown; the input clears for writing it once.
    if (checked.feedback === 'incorrect') {
      setWrongAnswer(written.trim());
      setWritten('');
    }
  };
  const next = () => {
    if (!session) return;
    void activateSound();
    const following = advance(session);
    setSession(following);
    setWritten('');
    setNote(null);
    setWrongAnswer(null);
    playFollowing(following, words, setPlaySource);
  };

  const kind: LessonKind | null = session
    ? {
        progress: session,
        hasWork: !!written.trim(),
        trail: t.englishTrail,
        eyebrow: t.englishTrail,
        finishedLabel: t.writeFinished,
        onAgain,
        practice: () =>
          question && (
            <EnglishWriteView
              t={t}
              question={question}
              status={lessonStatus(t, session, t.englishWord, true)}
              attempts={session.attempts}
              wrongAnswer={wrongAnswer}
              prompt={note}
              answer={written}
              playing={!!words.playing && playSource?.kind === 'speaker'}
              playFailed={words.failed}
              keyboard={keyboard}
              speakerRef={speakerRef}
              inputRef={inputRef}
              onAnswerChange={(value) => {
                if (session.solved) return;
                setWritten(value);
                setNote(null);
                if (session.feedback !== 'ready')
                  setSession((previous) => previous && clearFeedback(previous));
              }}
              onReplay={() => {
                setPlaySource({ kind: 'speaker' });
                void words.play(question.target);
              }}
              onRetryPlay={() => void words.retry()}
              onCheck={check}
              onNext={next}
            />
          ),
      }
    : null;

  return { kind, start };
}
