// SCRUM-399: Pokémon names (Memory topic, levels 1-2; English engine levels 4-5), as App runs it. Two hooks, as for the other
// games: useNamesState holds only state (its place in App is free), useNamesLesson the lesson.
// Same session rules as listen and choose (review, first-try score, Back/leave, bear mood); the
// difference: nothing plays by itself, a name is heard only when the child taps its button.
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Copy } from '../i18n';
import { lessonStatus } from '../lesson/lessonText';
import type { LessonKind, RunningLesson } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import { preloadSetArt } from '../logic/PokemonArt';
import {
  advance,
  clearFeedback,
  createSession,
  currentExercise,
  submitAnswer,
  type Session,
} from '../session';
import type { NameLevel } from './levels';
import type { NameGroup } from './nameGroups';
import PokemonNamesView from './PokemonNamesView';
import { checkName, generateNameSession, type NameQuestion } from './pokemonNames';
import { pokemonNameUrl, type WordSound } from './wordPlayer';

/** The lesson and the name chosen (unsent work; a picture id). */
export function useNamesState() {
  const [session, setSession] = useState<Session<NameQuestion> | null>(null);
  const [choice, setChoice] = useState('');
  // SCRUM-472: the character group of the lesson on screen (fixed for it and its Play again).
  const [group, setGroup] = useState<NameGroup>('favourites');
  const running: RunningLesson | null = session && { progress: session };
  /** Leaving the lesson: no session, nothing chosen. */
  const end = () => {
    setSession(null);
    setChoice('');
  };
  return { running, end, session, setSession, choice, setChoice, group, setGroup };
}

export type NamesState = ReturnType<typeof useNamesState>;

export function useNamesLesson(
  { session, setSession, choice, setChoice, group, setGroup }: NamesState,
  {
    t,
    words,
    nextRef,
    lessonRun,
  }: {
    t: Copy;
    /** App's shared word sound: a tapped name stops any word or name playing. */
    words: WordSound;
    nextRef: RefObject<HTMLButtonElement | null>;
    lessonRun: LessonRun;
  },
) {
  const { activateSound, freshRun, beginRun } = lessonRun;
  const namesRef = useRef<HTMLDivElement>(null);
  const question = session ? currentExercise(session) : undefined;
  useEffect(() => {
    if (!session || session.done) return; // the summary effect (App)
    if (session.solved) nextRef.current?.focus();
    else namesRef.current?.querySelector('button')?.focus();
    // Same rule as maths: move focus only on a new question, solved or done.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- intentional partial dependencies (see above)
  }, [question, session?.solved, session?.done]);
  useEffect(() => {
    if (!session || !question) return;
    // Warm the cache for this question's names and the next question's.
    const following = session.exercises[session.index + 1];
    words.preload([...question.options, ...(following ? following.options : [])], pokemonNameUrl);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- preload once per question
  }, [question]);
  /**
   * A new lesson. Nothing plays: the child hears a name only by tapping it. Every picture of the
   * lesson starts loading now, so a Next never waits for its picture on a slow connection.
   */
  const start = (level: NameLevel, size: number, bearPicks: boolean, characters: NameGroup) => {
    beginRun(size, { course: 'english', level }, bearPicks);
    freshRun();
    words.stop();
    setChoice('');
    setGroup(characters);
    const questions = generateNameSession(level, size, characters);
    preloadSetArt(
      'pokemon',
      questions.map((q) => q.target),
      undefined,
      undefined,
      { back: false },
    );
    setSession(createSession(questions));
  };
  /** A tap says the name and selects it (the feedback-sound mute does not apply, as for words). */
  const choose = (id: string) => {
    if (!session || session.solved) return;
    words.play({ kind: 'word', word: id }, id, pokemonNameUrl(id));
    setChoice(id);
    setSession((previous) => previous && clearFeedback(previous));
  };
  const check = () => {
    void activateSound();
    setSession((previous) => previous && submitAnswer(previous, choice, checkName));
  };
  /** The next question (or review, or the summary) starts quiet. */
  const next = () => {
    if (!session) return;
    void activateSound();
    words.stop();
    setSession(advance(session));
    setChoice('');
  };

  const kind: LessonKind | null = session
    ? {
        progress: session,
        hasWork: !!choice,
        finishedLabel: t.namesFinished,
        // Play again: the same level, count and group, whatever is remembered meanwhile.
        onAgain: () => start(session.exercises[0].level, session.exercises.length, false, group),
        practice: () =>
          question && (
            <PokemonNamesView
              t={t}
              question={question}
              status={lessonStatus(t, session, 'name')}
              choice={choice}
              playing={words.playing}
              playFailed={words.failed}
              namesRef={namesRef}
              nextRef={nextRef}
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
