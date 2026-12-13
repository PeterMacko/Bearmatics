// Maths and Small maths (SCRUM-141) as App runs them (SCRUM-335 RF-01 part 2). Two hooks, as for
// the other games: the shell needs the session early (sounds, summary focus, the menu layout)
// while the lesson needs the sound and run pieces that come later. useMathsState holds only state
// (its place in App is free); useMathsLesson sits where the maths focus effect sat in App, with
// the pad layout effect, which stays the last layout effect of App.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { FIRST_SIZE, menuState } from '../courseMenus';
import { MATH_LEVELS, SMALL_MATH_LEVELS, shownLevel, type Course } from '../courses';
import HintDialog from '../HintDialog';
import HintPanel from '../HintPanel';
import type { Copy, Language } from '../i18n';
import { lessonStatus } from '../lesson/lessonText';
import type { LessonKind, PickStart, RunningLesson } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import { PICTURE_THEMES } from '../PictureGroup';
import PracticeView from '../PracticeView';
import {
  advance,
  clearFeedback,
  createSession,
  currentExercise,
  MAX_HINT_STAGE,
  nextHintStage,
  openHintStage,
  submitAnswer,
  type Session,
} from '../session';
import { generateSession, type Level } from './engine';

/** The two menus' level and count, the lesson, its typed answer, the input mode, the hint window. */
export function useMathsState() {
  const [level, setLevel] = useState<Level>(1);
  const [size, setSize] = useState<number>(FIRST_SIZE);
  // Small maths (SCRUM-141) keeps its own choice while the app is open.
  const [smallLevel, setSmallLevel] = useState<Level>(SMALL_MATH_LEVELS[0].value);
  const [smallSize, setSmallSize] = useState<number>(FIRST_SIZE);
  const [session, setSession] = useState<Session | null>(null);
  // The lesson's level as shown in its course menu (Small maths or Maths).
  const [shown, setShown] = useState(1);
  const [answer, setAnswer] = useState('');
  const [inputMode, setInputMode] = useState<'pad' | 'native'>('native');
  const [hintOpen, setHintOpen] = useState(false);
  const running: RunningLesson | null = session && { progress: session };
  /** Leaving the lesson: no session, no answer. */
  const end = () => {
    setSession(null);
    setAnswer('');
  };
  return {
    running,
    end,
    level,
    setLevel,
    size,
    setSize,
    smallLevel,
    setSmallLevel,
    smallSize,
    setSmallSize,
    session,
    setSession,
    shown,
    setShown,
    answer,
    setAnswer,
    inputMode,
    setInputMode,
    hintOpen,
    setHintOpen,
  };
}

export type MathsState = ReturnType<typeof useMathsState>;

/** Starts a lesson; `pick`: started by "Bear picks a game" with its own level and size (SCRUM-309). */
export type MathsStart = (pick?: PickStart<Level> & { small: boolean }) => void;

export function useMathsLesson(
  state: MathsState,
  {
    t,
    language,
    course,
    touch,
    blocking,
    nextRef,
    lessonRun,
    play,
  }: {
    t: Copy;
    language: Language;
    /** The course menu on screen (Small maths starts its own levels). */
    course: Course | null;
    touch: boolean;
    /** Settings or the leave question is open (no new window over it). */
    blocking: boolean;
    nextRef: RefObject<HTMLButtonElement | null>;
    lessonRun: LessonRun;
    /** A game cue (useFeedbackAudio's; follows Mute). */
    play: (cue: 'pop') => void;
  },
) {
  const { level, setLevel, size, setSize, smallLevel, setSmallLevel, smallSize, setSmallSize } =
    state;
  const { session, setSession, shown, setShown } = state;
  const { answer, setAnswer, inputMode, setInputMode, hintOpen, setHintOpen } = state;
  const { activateSound, presentation, freshRun, beginRun, showNext } = lessonRun;
  const inputRef = useRef<HTMLInputElement>(null);
  const hintRef = useRef<HTMLButtonElement>(null);
  const padMode = touch || inputMode === 'pad';
  const editAnswer = (value: string) => {
    if (!session || session.solved || session.done) return;
    setAnswer(value);
    setSession((previous) => previous && clearFeedback(previous));
  };
  const padEdit = (key: string) => {
    editAnswer(
      key === 'clear' ? '' : key === 'backspace' ? answer.slice(0, -1) : (answer + key).slice(0, 3),
    );
  };
  const handleAnswerKey = (event: KeyboardEvent<HTMLElement>) => {
    if (
      !padMode ||
      session?.solved ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.nativeEvent.isComposing
    )
      return;
    if (/^[0-9]$/.test(event.key) || event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      padEdit(
        event.key === 'Backspace' ? 'backspace' : event.key === 'Delete' ? 'clear' : event.key,
      );
    }
  };
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (padMode && input && document.activeElement === input) {
      input.blur();
      input.focus({ preventScroll: true });
    }
  }, [padMode]);
  const toggleInputMode = () => {
    // Commit readonly before focusing; the editable fallback is a user gesture.
    inputRef.current?.blur();
    flushSync(() => setInputMode(padMode ? 'native' : 'pad'));
    inputRef.current?.focus();
  };
  useEffect(() => {
    if (!session || session.done) return; // the summary effect (App)
    if (session.solved) nextRef.current?.focus();
    else inputRef.current?.focus();
    // Move focus only when the exercise, solved or done state changes; depending on the whole
    // session would re-focus on every attempt or hint step.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- intentional partial dependencies (see above)
  }, [session?.index, session?.solved, session?.done]);
  const current = session ? currentExercise(session) : undefined;
  const pictureTheme =
    session && current
      ? PICTURE_THEMES[session.exercises.indexOf(current) % PICTURE_THEMES.length]
      : PICTURE_THEMES[0];
  const start: MathsStart = (pick) => {
    const small = pick ? pick.small : course === 'small';
    const lessonLevel = pick ? pick.level : small ? smallLevel : level;
    const lessonSize = pick ? pick.size : small ? smallSize : size;
    const levelShown = shownLevel(small ? SMALL_MATH_LEVELS : MATH_LEVELS, lessonLevel);
    freshRun();
    setAnswer('');
    // SCRUM-211: the first example appears with this tap; a new lesson overwrites the start.
    beginRun(lessonSize, { course: small ? 'small' : 'math', level: levelShown }, !!pick);
    setShown(levelShown);
    setSession(createSession(generateSession(lessonLevel, lessonSize)));
  };
  function submit(event: FormEvent) {
    event.preventDefault();
    void activateSound();
    setSession((previous) => previous && submitAnswer(previous, answer));
  }
  const next = () => {
    showNext();
    setHintOpen(false);
    setSession((previous) => previous && advance(previous));
    setAnswer('');
  };
  const openHint = () => {
    if (blocking || hintOpen) return;
    setSession((previous) => previous && openHintStage(previous));
    setHintOpen(true);
  };
  const showHint = () => setSession((previous) => previous && nextHintStage(previous));

  const kind: LessonKind | null = session
    ? {
        progress: session,
        hasWork: !!answer.trim(),
        trail: t.trail,
        onAgain: start,
        practice: () =>
          current && (
            <PracticeView
              t={t}
              level={shown}
              current={current}
              pictureTheme={pictureTheme}
              presentation={presentation}
              onPop={() => play('pop')}
              status={lessonStatus(t, session)}
              answer={answer}
              padMode={padMode}
              touch={touch}
              hintOpen={hintOpen}
              inputRef={inputRef}
              nextRef={nextRef}
              hintRef={hintRef}
              onSubmit={submit}
              onAnswerChange={editAnswer}
              onAnswerKey={handleAnswerKey}
              onPadKey={padEdit}
              onNext={next}
              onOpenHint={openHint}
              onToggleInputMode={toggleInputMode}
            />
          ),
      }
    : null;

  /** The hint window (App places it among its windows). */
  const hint = hintOpen && session && current && (
    <HintDialog
      title={t.hint}
      closeLabel={t.closeHint}
      nextLabel={session.hintStage >= MAX_HINT_STAGE ? t.allHints : t.nextHint}
      nextDisabled={session.hintStage >= MAX_HINT_STAGE}
      onClose={() => setHintOpen(false)}
      onNext={showHint}
      triggerRef={hintRef}
    >
      {session.reviewing && <p className="review-note">{t.reviewHelp}</p>}
      <HintPanel exercise={current} stage={session.hintStage} language={language} />
    </HintDialog>
  );

  // The two course menus.
  const smallMenu = menuState({
    level: smallLevel,
    setLevel: setSmallLevel,
    size: smallSize,
    setSize: setSmallSize,
    start,
  });
  const menu = menuState({ level, setLevel, size, setSize, start });
  return { kind, start, hint, smallMenu, menu };
}
