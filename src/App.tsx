import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { copy, type Language } from './i18n';
import Bear from './Bear';
import { useCompactPractice, useTouchCapability } from './useCompactPractice';
import HintPanel from './HintPanel';
import HintDialog from './HintDialog';
import LeaveDialog from './LeaveDialog';
import CourseChoice from './CourseChoice';
import EnglishHome, { type EnglishLevel } from './EnglishHome';
import LevelMenu from './LevelMenu';
import SettingsDialog from './SettingsDialog';
import AppBar, { type BarBack } from './AppBar';
import SummaryView from './SummaryView';
import { clearLessonStart, lessonTimeText, measureLessonTime } from './lessonTime';
import { lessonStatus } from './lesson/lessonText';
import type { LessonKind, PickStart, RunningLesson } from './lesson/types';
import { useLessonRun } from './lesson/useLessonRun';
import { useSearchLesson, useSearchState } from './wordsearch/useSearchLesson';
import { useMenuLayout } from './useMenuLayout';
import { COURSE_MENU } from './courseMenus';
import { engineLevel, SMALL_MATH_LEVELS, type Course } from './courses';
import EnglishPracticeView from './english/EnglishPracticeView';
import { checkWord, generateWordSession, type WordQuestion } from './english/listen';
import type { PlaySource } from './english/playSource';
import { useWordPlayer } from './english/wordPlayer';
import EnglishWriteView from './english/EnglishWriteView';
import { useKeyboardViewport } from './english/useKeyboardViewport';
import {
  checkWritten,
  generateWriteSession,
  writePrompt,
  type WriteQuestion,
} from './english/write';
import { useFeedbackAudio } from './useFeedbackAudio';
import { useMathsLesson, useMathsState } from './math/useMathsLesson';
import { usePatternLesson, usePatternState } from './logic/usePatternLesson';
import { useBearPathLesson, useBearPathState } from './logic/useBearPathLesson';
import { usePexesoLesson, usePexesoState } from './logic/usePexesoLesson';
import { isPexesoLevel } from './logic/pexeso';
import { isPatternLevel, type LogicMenuLevel } from './logic/levels';
import { PickAgeScreen, PickNextScreen } from './bearPicks/BearPicksScreens';
import { pickAnother, pickGame, type Game } from './bearPicks/picker';
import { readBearPicks, writeBearPicks, type PickSize } from './bearPicks/storage';
import { AccountButton } from './AccountButton';
import AccountScreens from './account/AccountScreens';
import { useAccount, useAccountLoad } from './account/useAccount';
import StreakChip from './progress/StreakChip';
import StreakOffer from './progress/StreakOffer';
import LeaderboardDialog from './progress/LeaderboardDialog';
import SummaryStreak from './progress/SummaryStreak';
import BadgeButton from './progress/BadgeButton';
import SummaryPoints, { SignInHint } from './progress/SummaryPoints';
import { staticFrame } from './progress/animation';
import { useLessonPoints } from './progress/useLessonPoints';
import {
  MAX_HINT_STAGE,
  advance,
  bearMood,
  clearFeedback,
  createSession,
  currentExercise,
  hasProgress,
  progressValue,
  submitAnswer,
  type LessonProgress,
  type Session,
} from './session';

/** `startLanguage`: the language the app opens in (`/?lang=sk|en` from the About page, SCRUM-218). */
export default function App({ startLanguage = 'en' }: { startLanguage?: Language } = {}) {
  const [language, setLanguage] = useState<Language>(startLanguage);
  // Maths and Small maths (the lesson itself: useMathsLesson below).
  const mathsState = useMathsState();
  // Course screen state: null is the course choice. Nothing is stored between visits.
  const [course, setCourse] = useState<Course | null>(null);
  // SCRUM-309 "Bear picks a game": the mode's screen (age or next game) with the game shown and
  // when the screen appeared (double-tap guard); the child's age and exercise count (device
  // storage); the game of the lesson running in the mode, and the last finished one.
  const [pick, setPick] = useState<{
    screen: 'age' | 'next';
    game: Game | null;
    shownAt: number;
  } | null>(null);
  const [pickAge, setPickAge] = useState<number | null>(null);
  const [pickSize, setPickSize] = useState<PickSize>(5);
  const [pickLesson, setPickLesson] = useState<Game | null>(null);
  const pickLast = useRef<Game | null>(null);
  // When Stop led to the course choice (QA321-01): the rest of its double tap must not open
  // the course card that sits where Stop was.
  const [courseSettleAt, setCourseSettleAt] = useState<number | null>(null);
  const [englishLevel, setEnglishLevel] = useState<EnglishLevel>(1);
  const [englishSize, setEnglishSize] = useState(10);
  const [englishSession, setEnglishSession] = useState<Session<WordQuestion> | null>(null);
  const [choice, setChoice] = useState('');
  // English level 3 (listen and write).
  const [writeSession, setWriteSession] = useState<Session<WriteQuestion> | null>(null);
  const [written, setWritten] = useState('');
  const [writeNote, setWriteNote] = useState<'empty' | 'letters' | null>(null);
  const [wrongAnswer, setWrongAnswer] = useState<string | null>(null);
  const writeInputRef = useRef<HTMLInputElement>(null);
  const keyboard = useKeyboardViewport(writeInputRef, !!writeSession && !writeSession.done);
  // What started the current sound: the speaker or one word button. Only that control animates,
  // so playing the target never highlights its button and a word tap never animates the speaker.
  const [playSource, setPlaySource] = useState<PlaySource | null>(null);
  const words = useWordPlayer();
  // SCRUM-262: the Logic course menu's level and exercise count. Its games each keep their own
  // state: Levels 1-2 the bear's path (SCRUM-289: 2 around the stones), 3-5 picture patterns
  // (SCRUM-299), 6-8 Pexeso; the games themselves are the use*Lesson hooks below.
  const [logicSize, setLogicSize] = useState(10);
  const [logicLevel, setLogicLevel] = useState<LogicMenuLevel>(1);
  const bearPathState = useBearPathState();
  const patternState = usePatternState();
  const pexesoState = usePexesoState();
  // SCRUM-241: Word search (the lesson itself: useSearchLesson below).
  const searchState = useSearchState();
  const asRunning = (progress: LessonProgress | null): RunningLesson | null =>
    progress && { progress };
  // Every game's state, in the order the lessons are ended on the way out.
  const games = [mathsState, bearPathState, patternState, searchState, pexesoState];
  // The lesson on screen, whichever game: drives bear, progress, Back and feedback sounds.
  const running =
    mathsState.running ??
    asRunning(englishSession) ??
    asRunning(writeSession) ??
    bearPathState.running ??
    patternState.running ??
    searchState.running ??
    pexesoState.running;
  const active = running?.progress ?? null;
  // Set on every screen change: the new screen's heading takes focus (effect below).
  const focusMenuHeading = useRef(false);
  // Optional account (SCRUM-97). Everything works signed out; the server may be missing.
  const accountState = useAccount(() => {
    focusMenuHeading.current = true;
  });
  const {
    account,
    setAccount,
    accountKnown,
    accountScreen,
    privacyFrom,
    accountNotice,
    googleReady,
    openAccount,
  } = accountState;
  const menuRef = useMenuLayout(
    !active && !accountScreen && !pick,
    language,
    mathsState.level,
    course ?? 'choice',
  );
  const menuHeadingRef = useRef<HTMLHeadingElement>(null);
  // SCRUM-249: the dress screen open over an account form; Back closes it.
  const [closeSubView, setCloseSubView] = useState<(() => void) | null>(null);
  const onSubView = useCallback((close: (() => void) | null) => setCloseSubView(() => close), []);
  const navigate = (next: Course | null) => {
    focusMenuHeading.current = true;
    setCourse(next);
  };
  const practising = !!active;
  // After navigation (not on first load): the new screen starts at the top, so the bar is in
  // view, and focus moves to its heading (also after leaving a lesson, QA139-01/02).
  useEffect(() => {
    if (!focusMenuHeading.current) return;
    focusMenuHeading.current = false;
    window.scrollTo(0, 0);
    menuHeadingRef.current?.focus({ preventScroll: true });
  }, [course, accountScreen, practising, pick?.screen, pick?.shownAt]);
  useAccountLoad(accountState);
  const compact = useCompactPractice();
  const touch = useTouchCapability();
  const [leaveOpen, setLeaveOpen] = useState(false);
  const { hintOpen } = mathsState;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLButtonElement>(null);
  const {
    soundEnabled,
    soundReady,
    soundBusy,
    audioUnavailable,
    activateSound,
    toggleSound,
    resetForNewSession,
    playBadge,
    playPop,
    playStep,
    playFlip,
    playGrowl,
  } = useFeedbackAudio(
    running?.sounds === 'fanfare-only' ? undefined : active?.feedback,
    running?.sounds === 'fanfare-only' ? undefined : active?.attempts,
    active?.done,
  );
  // SCRUM-148: the leaderboard window (from the points + bar button).
  const [boardOpen, setBoardOpen] = useState(false);
  const boardTrigger = useRef<HTMLButtonElement | null>(null);
  const finishedFirstTry = active?.done ? active.firstTry : null;
  const {
    points,
    streak,
    showProgress,
    streakAtStart,
    offer,
    offerOpen,
    closeOffer,
    warming,
    setWarming,
    lessonSave,
    beginLesson,
    saveLesson,
    endLesson,
    newBadge,
    shownFrame,
    nextMultiplier,
  } = useLessonPoints({ account, accountKnown, finishedFirstTry, playBadge });
  // Presentation counter, picture demo and the start/Next prologue of every lesson run.
  const lessonRun = useLessonRun({ resetForNewSession, activateSound, beginLesson });
  const { freshRun, beginRun, hideDemo } = lessonRun;
  const nextRef = useRef<HTMLButtonElement>(null);
  const summaryRef = useRef<HTMLHeadingElement>(null);
  const t = copy[language];
  // Every lesson's typed or chosen answer; each start sets its own again anyway.
  const resetAnswers = () => {
    setChoice('');
    setWritten('');
    setWriteNote(null);
    setWrongAnswer(null);
    bearPathState.clearPlan();
  };
  // Both ways out of a lesson (Back/summary and the leave dialog) end here.
  const endPractice = () => {
    endLesson();
    clearLessonStart(); // SCRUM-211: leaving a lesson removes its start time
    focusMenuHeading.current = true;
    words.stop();
    setEnglishSession(null);
    setWriteSession(null);
    for (const game of games) game.end();
    hideDemo();
    resetAnswers();
    // SCRUM-309: leaving a lesson or its summary ends "Bear picks a game" (Next game opens it
    // again right after this).
    setPick(null);
    setPickLesson(null);
  };
  // What to open after leaving a lesson (the profile button asks like Back, then opens it).
  const afterLeave = useRef<(() => void) | null>(null);
  const requestLeave = (then: (() => void) | null = null) => {
    if (settingsOpen || hintOpen || leaveOpen || pexesoState.helpOpen) return;
    afterLeave.current = then;
    if (lessonKind && hasProgress(lessonKind.progress, lessonKind.hasWork)) setLeaveOpen(true);
    else {
      endPractice();
      then?.();
    }
  };
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  // When any lesson ends, its summary heading takes focus (with the lesson's focus options). Only
  // one lesson runs at a time, so this is the moment the lesson on screen turns done.
  const lessonDone = !!active?.done;
  useEffect(() => {
    if (!lessonDone) return;
    const options = running?.summaryFocus;
    if (options) summaryRef.current?.focus(options);
    else summaryRef.current?.focus();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- focus only when a lesson ends
  }, [lessonDone]);
  // Its focus effect runs here, where it ran in App.
  const maths = useMathsLesson(mathsState, {
    t,
    course,
    touch,
    settingsOpen,
    leaveOpen,
    nextRef,
    lessonRun,
    playPop,
  });
  const speakerRef = useRef<HTMLButtonElement>(null);
  const englishQuestion = englishSession ? currentExercise(englishSession) : undefined;
  useEffect(() => {
    if (!englishSession || englishSession.done) return; // the summary effect above
    if (englishSession.solved) nextRef.current?.focus();
    else speakerRef.current?.focus();
    // Same rule as maths: move focus only on a new question, solved or done.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- intentional partial dependencies (see above)
  }, [englishQuestion, englishSession?.solved, englishSession?.done]);
  useEffect(() => {
    if (!englishSession || !englishQuestion) return;
    // Warm the cache for this question's buttons and the next target.
    const following = englishSession.exercises[englishSession.index + 1];
    words.preload([...englishQuestion.options, ...(following ? following.options : [])]);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- preload once per question
  }, [englishQuestion]);
  const writeQuestion = writeSession ? currentExercise(writeSession) : undefined;
  useEffect(() => {
    // The input keeps focus through the question (Enter checks, then Enter goes on), so an open
    // on-screen keyboard stays open between words. The summary effect above covers done.
    if (writeSession && !writeSession.done) writeInputRef.current?.focus({ preventScroll: true });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- move focus per question only
  }, [writeQuestion, writeSession?.done]);
  // Its board focus effect runs here, where it ran in App.
  const pexeso = usePexesoLesson(pexesoState, {
    t,
    signedIn: !!account,
    signedOut: accountKnown && !account,
    settingsOpen,
    leaveOpen,
    lessonRun,
    playFlip,
  });
  const modalOpen =
    leaveOpen || hintOpen || settingsOpen || offerOpen || boardOpen || pexesoState.helpOpen;
  // SCRUM-262: the Logic menu's level picks the game (1-2 bear path, 3-5 patterns, 6-8 Pexeso);
  // each game starts its own lesson (the two picture games with their demo).
  const startLogic = (pick?: PickStart<LogicMenuLevel>) => {
    const lessonLevel = pick ? pick.level : logicLevel;
    const lessonSize = pick ? pick.size : logicSize;
    if (isPexesoLevel(lessonLevel)) pexeso.start(lessonLevel, !!pick);
    else if (isPatternLevel(lessonLevel)) patterns.start(lessonLevel, lessonSize, !!pick);
    else bearPath.start(lessonLevel, lessonSize, !!pick);
  };
  const bearPath = useBearPathLesson(bearPathState, {
    t,
    keysActive: !modalOpen,
    nextRef,
    lessonRun,
    playStep,
    onAgain: startLogic,
  });
  const patterns = usePatternLesson(patternState, {
    t,
    nextRef,
    lessonRun,
    onAgain: startLogic,
  });
  // Its word preload effect runs here, where it ran in App.
  const search = useSearchLesson(searchState, {
    t,
    words,
    playSource,
    setPlaySource,
    nextRef,
    lessonRun,
    playPop,
  });
  // English: the Start/Next tap is the gesture that lets the new word play straight away.
  const startEnglish = (pick?: PickStart<EnglishLevel>) => {
    const lessonLevel = pick ? pick.level : englishLevel;
    const lessonSize = pick ? pick.size : englishSize;
    beginRun(lessonSize, { course: 'english', level: lessonLevel }, !!pick);
    freshRun({ keepPresentation: true });
    let first: string;
    if (lessonLevel === 3) {
      setWritten('');
      setWriteNote(null);
      setWrongAnswer(null);
      const created = createSession(generateWriteSession(lessonSize));
      setWriteSession(created);
      first = created.exercises[0].target;
    } else {
      setChoice('');
      const created = createSession(generateWordSession(lessonLevel, lessonSize));
      setEnglishSession(created);
      first = created.exercises[0].target;
    }
    setPlaySource({ kind: 'speaker' });
    void words.play(first);
  };
  const chooseWord = (word: string) => {
    if (!englishSession || englishSession.solved) return;
    setPlaySource({ kind: 'word', word });
    void words.play(word);
    setChoice(word);
    setEnglishSession((previous) => previous && clearFeedback(previous));
  };
  const checkChoice = () => {
    void activateSound();
    setEnglishSession((previous) => previous && submitAnswer(previous, choice, checkWord));
  };
  const checkWrite = () => {
    if (!writeSession || writeSession.solved) return;
    void activateSound();
    const note = writePrompt(written);
    setWriteNote(note);
    if (note) return; // empty or not letters: a gentle prompt, not a try
    const checked = submitAnswer(writeSession, written, checkWritten);
    setWriteSession(checked);
    // Wrong: the word is shown; the input clears for writing it once.
    if (checked.feedback === 'incorrect') {
      setWrongAnswer(written.trim());
      setWritten('');
    }
  };
  // After Next in an English lesson: the new word plays from this tap; the summary is quiet.
  const playFollowing = <E extends { target: string }>(following: Session<E>) => {
    const question = currentExercise(following);
    setPlaySource({ kind: 'speaker' });
    if (!following.done && question) void words.play(question.target);
    else words.stop();
  };
  const nextWrite = () => {
    if (!writeSession) return;
    void activateSound();
    const following = advance(writeSession);
    setWriteSession(following);
    setWritten('');
    setWriteNote(null);
    setWrongAnswer(null);
    playFollowing(following);
  };
  const nextWord = () => {
    if (!englishSession) return;
    void activateSound();
    const following = advance(englishSession);
    setEnglishSession(following);
    setChoice('');
    playFollowing(following);
  };

  // SCRUM-309 "Bear picks a game": random games that suit the child's age, one after another.
  const showPick = (screen: 'age' | 'next', game: Game | null) => {
    focusMenuHeading.current = true;
    setPick({ screen, game, shownAt: performance.now() });
  };
  const openBearPicks = () => {
    // A fresh run: the age and count from the device (blocked storage: ask, start at 5).
    const stored = readBearPicks();
    setPickAge(stored.age);
    setPickSize(stored.size);
    pickLast.current = null;
    if (stored.age === null) showPick('age', null);
    else showPick('next', pickGame(stored.age, [], Math.random));
  };
  const choosePickAge = (age: number) => {
    setPickAge(age);
    writeBearPicks({ age, size: pickSize });
    showPick('next', pickGame(age, [pickLast.current], Math.random));
  };
  const choosePickSize = (n: number) => {
    setPickSize(n as PickSize);
    writeBearPicks({ age: pickAge, size: n as PickSize });
  };
  const chooseAnother = () => {
    if (!pick?.game || pickAge === null) return;
    // Same screen (no new heading focus), but a new game under the finger: the guard time
    // restarts, so a double tap picks once in every engine (QA321-04) and cannot start Play.
    setPick({
      ...pick,
      game: pickAnother(pickAge, pick.game, pickLast.current, Math.random),
      shownAt: performance.now(),
    });
  };
  const stopPick = () => {
    focusMenuHeading.current = true;
    setPick(null);
    setCourseSettleAt(performance.now());
  };
  /** Summary "Stop" in the mode: the course choice, guarded like Stop on the next-game screen. */
  const stopPickSummary = () => {
    endPractice();
    setCourseSettleAt(performance.now());
  };
  const playPick = () => {
    const game = pick?.game;
    if (!game) return;
    const size = pickSize;
    setPick(null);
    setPickLesson(game);
    // Started from this tap (the English word plays from it, as from Start).
    if (game.course === 'small')
      maths.start({
        size,
        small: true,
        level: engineLevel(SMALL_MATH_LEVELS, game.shown)!,
      });
    else if (game.course === 'math') maths.start({ level: game.shown, size, small: false });
    else if (game.course === 'logic') startLogic({ level: game.shown, size });
    else if (game.course === 'english') startEnglish({ level: game.shown, size });
    else search.start({ level: game.shown, size });
  };
  /** Summary "Next game": the finished game is the last one and stays out of the next pick. */
  const nextPickGame = () => {
    const last = pickLesson;
    endPractice();
    pickLast.current = last;
    if (pickAge === null) showPick('age', null);
    else showPick('next', pickGame(pickAge, [last], Math.random));
  };

  // The lesson on screen, whichever kind: one summary, one position text and one Next label.
  const lessonKind: LessonKind | null =
    pexeso.kind ??
    search.kind ??
    patterns.kind ??
    bearPath.kind ??
    (writeSession
      ? {
          progress: writeSession,
          hasWork: !!written.trim(),
          trail: t.englishTrail,
          eyebrow: t.englishTrail,
          finishedLabel: t.writeFinished,
          onAgain: startEnglish,
          practice: () =>
            writeQuestion && (
              <EnglishWriteView
                t={t}
                question={writeQuestion}
                status={lessonStatus(t, writeSession, t.englishWord, true)}
                attempts={writeSession.attempts}
                wrongAnswer={wrongAnswer}
                prompt={writeNote}
                answer={written}
                playing={!!words.playing && playSource?.kind === 'speaker'}
                playFailed={words.failed}
                keyboard={keyboard}
                speakerRef={speakerRef}
                inputRef={writeInputRef}
                onAnswerChange={(value) => {
                  if (writeSession.solved) return;
                  setWritten(value);
                  setWriteNote(null);
                  if (writeSession.feedback !== 'ready')
                    setWriteSession((previous) => previous && clearFeedback(previous));
                }}
                onReplay={() => {
                  setPlaySource({ kind: 'speaker' });
                  void words.play(writeQuestion.target);
                }}
                onRetryPlay={() => void words.retry()}
                onCheck={checkWrite}
                onNext={nextWrite}
              />
            ),
        }
      : englishSession
        ? {
            progress: englishSession,
            hasWork: !!choice.trim(),
            trail: t.englishTrail,
            eyebrow: t.englishTrail,
            finishedLabel: t.englishFinished,
            onAgain: startEnglish,
            practice: () =>
              englishQuestion && (
                <EnglishPracticeView
                  t={t}
                  question={englishQuestion}
                  status={lessonStatus(t, englishSession, t.englishWord, true)}
                  choice={choice}
                  playing={words.playing ? playSource : null}
                  playFailed={words.failed}
                  speakerRef={speakerRef}
                  nextRef={nextRef}
                  onReplay={() => {
                    setPlaySource({ kind: 'speaker' });
                    void words.play(englishQuestion.target);
                  }}
                  onRetryPlay={() => void words.retry()}
                  onChoose={chooseWord}
                  onCheck={checkChoice}
                  onNext={nextWord}
                />
              ),
          }
        : null) ??
    maths.kind;

  // The bear: from the progress, unless the game wants another face (a Pexeso miss).
  const bearRule = lessonKind?.bear;
  // A lesson in progress (not its summary): the bar shows no profile, so a child cannot leave
  // the lesson by mistake (SCRUM-133). Back still asks before leaving.
  const inLesson = !!active && !active.done;
  const back: BarBack | null = active
    ? {
        // SCRUM-309: a "Bear picks a game" lesson goes back to the course choice.
        label: pickLesson ? t.backToCourses : t.back,
        onClick: active.done ? endPractice : () => requestLeave(),
      }
    : accountScreen
      ? {
          label: t.account.back,
          // SCRUM-249: on the dress screen Back cancels it (back to the form it came from).
          onClick: () =>
            closeSubView
              ? closeSubView()
              : openAccount(
                  accountScreen === 'privacy'
                    ? privacyFrom
                    : accountScreen === 'signup'
                      ? 'signin'
                      : null,
                ),
        }
      : pick
        ? { label: t.backToCourses, onClick: stopPick }
        : course
          ? { label: t.backToCourses, onClick: () => navigate(null) }
          : null;

  const summaryPoints =
    account && shownFrame ? (
      <SummaryPoints
        t={t.points}
        save={lessonSave}
        frame={shownFrame}
        newBadge={newBadge}
        onRetry={() => active && void saveLesson(active.firstTry)}
      />
    ) : account && lessonSave ? (
      <SummaryPoints
        t={t.points}
        save={lessonSave.state === 'saved' ? null : lessonSave}
        frame={staticFrame(0)}
        newBadge={0}
        onRetry={() => active && void saveLesson(active.firstTry)}
      />
    ) : null;
  // SCRUM-211: measured once when the summary appears (a finished session object never changes),
  // so switching language later does not move the time on.
  const doneSession = active?.done ? active : null;
  const lessonTime = useMemo(() => (doneSession ? measureLessonTime() : null), [doneSession]);
  const summaryFooter = accountKnown && !account ? <SignInHint t={t.points} /> : null;
  const summaryStreak =
    account && streak && lessonSave?.state === 'saved' ? (
      <SummaryStreak t={t.points} before={streakAtStart.current} streak={streak} />
    ) : null;

  return (
    <div
      className={`app-shell ${!active && !accountScreen ? 'menu-shell' : ''} ${!active && accountScreen ? 'account-shell' : ''} ${compact && active && !active.done ? 'compact-practice' : ''}`}
    >
      {lessonKind && !lessonKind.progress.done && (
        <progress
          className="viewport-progress"
          aria-label={lessonKind.trail}
          max={lessonKind.progress.exercises.length}
          value={progressValue(lessonKind.progress)}
        />
      )}
      <h1 className="sr-only">Bearmatics</h1>
      <AppBar
        label={t.appBar}
        back={back}
        inert={modalOpen}
        layoutKey={`${language}:${course}:${pick?.screen}:${accountScreen}:${!!active}:${account?.nickname}`}
      >
        {account && points !== null && shownFrame && (
          <BadgeButton
            t={t.points}
            points={points}
            frame={shownFrame}
            onLeaderboard={(button) => {
              boardTrigger.current = button;
              setBoardOpen(true);
            }}
          />
        )}
        {account && streak && <StreakChip t={t.points} streak={streak} warming={warming} />}
        {/* The same bar on every screen: in a lesson the profile asks first, like Back. */}
        <AccountButton
          t={t.account}
          account={account}
          onClick={() => {
            const open = () => openAccount(account ? 'profile' : 'signin');
            if (inLesson) requestLeave(open);
            else {
              if (active) endPractice(); // the summary: nothing left to lose
              setPick(null); // the profile ends "Bear picks a game" like Stop
              open();
            }
          }}
        />
        <button
          ref={settingsRef}
          className="corner-button settings-button"
          type="button"
          aria-label={t.settings}
          aria-haspopup="dialog"
          aria-expanded={settingsOpen}
          onClick={() => {
            if (!hintOpen && !leaveOpen) setSettingsOpen(true);
          }}
        >
          <span aria-hidden="true">⚙</span>
        </button>
      </AppBar>
      <main ref={menuRef} className={`workspace ${active ? 'in-session' : ''}`} inert={modalOpen}>
        <aside className="companion">
          <div className="bear-scene">
            <span className="scene-ring" />
            <Bear
              idleWink={!active}
              key={`${active?.done}:${active?.feedback}:${active?.attempts}:${!!bearRule}`}
              mood={bearRule ? bearRule.mood : bearMood(active)}
              reacting={
                !!bearRule?.reacting ||
                (!!active &&
                  !active.done &&
                  (active.feedback === 'correct' || active.feedback === 'incorrect'))
              }
              bubble={t.bearTap}
              onTap={playGrowl}
            />
            <span className="scene-leaf leaf-one" />
            <span className="scene-leaf leaf-two" />
          </div>
        </aside>
        {lessonKind ? (
          lessonKind.progress.done ? (
            <SummaryView
              t={t}
              eyebrow={lessonKind.eyebrow}
              finishedLabel={lessonKind.finishedLabel}
              total={lessonKind.progress.exercises.length}
              firstTry={lessonKind.progress.firstTry}
              lines={lessonKind.summaryLines}
              headingRef={summaryRef}
              time={lessonTime && lessonTimeText(lessonKind.timeCopy ?? t.lessonTime, lessonTime)}
              points={summaryPoints}
              footer={summaryFooter}
              streak={summaryStreak}
              onAgain={pickLesson ? nextPickGame : lessonKind.onAgain}
              onBack={pickLesson ? stopPickSummary : endPractice}
              againLabel={pickLesson ? t.bearPicks.nextGame : undefined}
              backLabel={pickLesson ? t.bearPicks.stop : undefined}
            />
          ) : (
            lessonKind.practice()
          )
        ) : accountScreen ? (
          <AccountScreens
            t={t.account}
            screen={accountScreen}
            account={account}
            notice={accountNotice}
            googleReady={googleReady}
            headingRef={menuHeadingRef}
            onAccount={setAccount}
            onOpen={openAccount}
            onSubView={onSubView}
          />
        ) : pick ? (
          pick.screen === 'next' && pick.game && pickAge !== null ? (
            <PickNextScreen
              t={t}
              game={pick.game}
              age={pickAge}
              size={pickSize}
              showSizes={!(pick.game.course === 'logic' && isPexesoLevel(pick.game.shown))}
              multiplier={nextMultiplier({ course: pick.game.course, level: pick.game.shown })}
              shownAt={pick.shownAt}
              headingRef={menuHeadingRef}
              onSize={choosePickSize}
              onPlay={playPick}
              onAnother={chooseAnother}
              onStop={stopPick}
              onChangeAge={() => showPick('age', null)}
              signedIn={!!account}
              signedOut={accountKnown && !account}
            />
          ) : (
            <PickAgeScreen
              t={t}
              age={pickAge}
              shownAt={pick.shownAt}
              headingRef={menuHeadingRef}
              onAge={choosePickAge}
            />
          )
        ) : course === 'small' ? (
          <LevelMenu
            t={t}
            {...COURSE_MENU.small(t)}
            headingRef={menuHeadingRef}
            level={mathsState.smallLevel}
            size={mathsState.smallSize}
            course="small"
            nextMultiplier={(shown) => nextMultiplier({ course: 'small', level: shown })}
            onLevelChange={mathsState.setSmallLevel}
            onSizeChange={mathsState.setSmallSize}
            onStart={maths.start}
          />
        ) : course === 'logic' ? (
          <LevelMenu
            t={t}
            {...COURSE_MENU.logic(t)}
            headingRef={menuHeadingRef}
            level={logicLevel}
            size={logicSize}
            course="logic"
            nextMultiplier={(shown) => nextMultiplier({ course: 'logic', level: shown })}
            onLevelChange={setLogicLevel}
            onSizeChange={setLogicSize}
            onStart={startLogic}
          />
        ) : course === 'wordsearch' ? (
          <LevelMenu
            t={t}
            {...COURSE_MENU.wordsearch(t)}
            headingRef={menuHeadingRef}
            level={searchState.level}
            size={searchState.size}
            course="wordsearch"
            nextMultiplier={(shown) => nextMultiplier({ course: 'wordsearch', level: shown })}
            onLevelChange={searchState.setLevel}
            onSizeChange={searchState.setSize}
            onStart={search.start}
          />
        ) : course === 'math' ? (
          <LevelMenu
            t={t}
            {...COURSE_MENU.math(t)}
            headingRef={menuHeadingRef}
            level={mathsState.level}
            size={mathsState.size}
            course="math"
            nextMultiplier={(shown) => nextMultiplier({ course: 'math', level: shown })}
            onLevelChange={mathsState.setLevel}
            onSizeChange={mathsState.setSize}
            onStart={maths.start}
          />
        ) : course === 'english' ? (
          <EnglishHome
            t={t}
            level={englishLevel}
            size={englishSize}
            headingRef={menuHeadingRef}
            nextMultiplier={(shown) => nextMultiplier({ course: 'english', level: shown })}
            onLevelChange={setEnglishLevel}
            onSizeChange={setEnglishSize}
            onStart={startEnglish}
          />
        ) : (
          <CourseChoice
            t={t}
            headingRef={menuHeadingRef}
            onChoose={navigate}
            onBearPicks={openBearPicks}
            settleSince={courseSettleAt}
            signedOut={accountKnown && !account}
            signedIn={!!account}
          />
        )}
      </main>
      {boardOpen && account && (
        <LeaderboardDialog
          t={t.points}
          hidden={!account.leaderboard}
          triggerRef={boardTrigger}
          onClose={() => setBoardOpen(false)}
        />
      )}
      {offerOpen && offer && (
        <StreakOffer
          t={t.points}
          offer={offer.offer}
          points={offer.points}
          onAnswered={showProgress}
          onWarm={() => {
            setWarming(true);
            playBadge();
          }}
          onClose={closeOffer}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          t={t}
          language={language}
          soundEnabled={soundEnabled}
          soundReady={soundReady}
          soundBusy={soundBusy}
          audioUnavailable={audioUnavailable}
          triggerRef={settingsRef}
          onLanguageChange={setLanguage}
          onToggleSound={toggleSound}
          onAbout={(event) => {
            // SCRUM-218: the About page replaces the app; work in a lesson is asked about first.
            if (!inLesson || !lessonKind || !hasProgress(lessonKind.progress, lessonKind.hasWork)) {
              clearLessonStart(); // leaving for the About page leaves the lesson too
              return;
            }
            event.preventDefault();
            const href = event.currentTarget.href;
            setSettingsOpen(false);
            afterLeave.current = () => window.location.assign(href);
            setLeaveOpen(true);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {maths.hint && (
        <HintDialog
          title={t.hint}
          closeLabel={t.closeHint}
          nextLabel={maths.hint.session.hintStage >= MAX_HINT_STAGE ? t.allHints : t.nextHint}
          nextDisabled={maths.hint.session.hintStage >= MAX_HINT_STAGE}
          onClose={() => mathsState.setHintOpen(false)}
          onNext={maths.hint.showHint}
          triggerRef={maths.hint.hintRef}
        >
          {maths.hint.session.reviewing && <p className="review-note">{t.reviewHelp}</p>}
          <HintPanel
            exercise={maths.hint.current}
            stage={maths.hint.session.hintStage}
            language={language}
          />
        </HintDialog>
      )}
      {pexeso.helpDialog}
      {leaveOpen && (
        <LeaveDialog
          t={t}
          onStay={() => {
            afterLeave.current = null;
            setLeaveOpen(false);
          }}
          onLeave={() => {
            setLeaveOpen(false);
            // QA321-06: leaving a Bear picks lesson shows the course choice; the rest of a double
            // tap on "Choose a new trail" must not open the card under it.
            if (pickLesson) setCourseSettleAt(performance.now());
            endPractice();
            afterLeave.current?.();
            afterLeave.current = null;
          }}
        />
      )}
    </div>
  );
}
