import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { copy, type Language } from './i18n';
import Bear from './Bear';
import { useCompactPractice, useTouchCapability } from './useCompactPractice';
import CourseChoice from './CourseChoice';
import LevelMenu from './LevelMenu';
import AppBar from './AppBar';
import SummaryView from './SummaryView';
import { clearLessonStart, lessonTimeText, measureLessonTime } from './lessonTime';
import type { LessonKind } from './lesson/types';
import { useLessonRun } from './lesson/useLessonRun';
import { useSearchLesson, useSearchState } from './wordsearch/useSearchLesson';
import { useMenuLayout } from './useMenuLayout';
import { FIRST_SIZE, type MenuState } from './courseMenus';
import { engineLevel, SMALL_MATH_LEVELS, type Course } from './courses';
import { courseGame, ONE_GAME_TOPICS, subjectOf, type Topic } from './menuTree';
import { topicCourse, topicMenu, topicShown, topicValue, type MenuPlace } from './topicMenus';
import SubjectChoice from './SubjectChoice';
import { ShownLevelContext } from './lesson/PracticeHeader';
import type { Level } from './math/engine';
import type { LogicMenuLevel } from './logic/levels';
import type { EnglishLevel } from './english/levels';
import type { SearchLevel } from './wordsearch/grid';
import { useWordSound } from './english/wordPlayer';
import { useEnglishCourse } from './english/useEnglishCourse';
import { useListenState } from './english/useListenLesson';
import { useWriteState } from './english/useWriteLesson';
import { useNamesState } from './english/useNamesLesson';
import { useFeedbackAudio } from './useFeedbackAudio';
import { useMathsLesson, useMathsState } from './math/useMathsLesson';
import { useLogicCourse } from './logic/useLogicCourse';
import { usePatternState } from './logic/usePatternLesson';
import { useBearPathState } from './logic/useBearPathLesson';
import { usePexesoState } from './logic/usePexesoLesson';
import { useTrailState } from './logic/useTrailLesson';
import { levelOfSize, useDuoState } from './duo/useDuoState';
import { useDuoLesson } from './duo/useDuoLesson';
import DuoScreens from './duo/DuoScreens';
import DuoCancelDialog from './duo/DuoCancelDialog';
import { PickAgeScreen, PickNextScreen } from './bearPicks/BearPicksScreens';
import { useBearPicks } from './bearPicks/useBearPicks';
import { AccountButton } from './AccountButton';
import LeaderboardDialog from './progress/LeaderboardDialog';
import SettingsDialog from './SettingsDialog';
import AccountScreens from './account/AccountScreens';
import { useAccount, useAccountLoad } from './account/useAccount';
import StreakChip from './progress/StreakChip';
import TestStreakForm from './progress/TestStreakForm';
import SummaryStreak from './progress/SummaryStreak';
import HoneyMomentScreen from './progress/HoneyMomentScreen';
import BadgeButton from './progress/BadgeButton';
import SummaryPoints, { SignInHint } from './progress/SummaryPoints';
import { staticFrame } from './progress/animation';
import { useLessonPoints } from './progress/useLessonPoints';
import { bearMood, progressValue } from './session';
import type { Route } from './routing/route';
import { useLeaveQuestion } from './routing/useLeaveQuestion';
import { useScreenRoutes } from './routing/useScreenRoutes';
import { useScreenFocus } from './routing/useScreenFocus';
import { barBack } from './routing/barBack';

// Every game, in the order the lessons are ended on the way out (and looked for on screen).
const GAMES = [
  'maths',
  'listen',
  'write',
  'names',
  'bearPath',
  'patterns',
  'search',
  'pexeso',
  'trail',
  'duo',
] as const;
type GameName = (typeof GAMES)[number];

/**
 * `startRoute`: the screen address the app was opened with (SCRUM-377, main.tsx); without one the
 * app opens English Home.
 */
export default function App({ startRoute }: { startRoute?: Route } = {}) {
  const start = startRoute ?? { language: 'en', screen: { name: 'home' } };
  const [language, setLanguage] = useState<Language>(start.language);
  // Maths and Small maths (the lesson itself: useMathsLesson below).
  const mathsState = useMathsState();
  // SCRUM-403: the menu place: Home (null), a subject's screen or a topic's level menu. A topic's
  // games run in its course (the course's menu state and lesson). Nothing is stored between visits.
  const [place, setPlace] = useState<MenuPlace>(null);
  const topic = place && 'topic' in place ? place.topic : null;
  const subject = place && 'subject' in place ? place.subject : null;
  const course: Course | null = topic && topicCourse(topic);
  // A Home card tap opened the subject screen: its double tap must not open a topic card.
  const [subjectSettle, setSubjectSettle] = useState<number | null>(null);
  // SCRUM-408 (code review L2): a topic card tap opened the level menu: its double tap must not
  // choose a level or start. SCRUM-472 (code review M1): nor may the double tap that leaves a
  // lesson choose a level or a character group; Start (like the count) works at once there, as
  // before.
  const [topicSettle, setTopicSettle] = useState<{ at: number; from: 'card' | 'lesson' } | null>(
    null,
  );
  // SCRUM-408 (code review L1): each topic's level and count, kept while the app runs (nothing
  // stored), so sibling topics of one course (Add & subtract / Multiply & divide) keep their own.
  const topicMemory = useRef<Partial<Record<Topic, { value: number; size: number }>>>({});
  // SCRUM-309 "Bear picks a game": random games that suit the child's age, one after another
  // (its inputs run on taps only).
  const picks = useBearPicks({
    onScreenChange: () => {
      screenFocus.focusNext(true);
    },
    endPractice: () => endPractice(),
    startGame: (game, size) => {
      // SCRUM-403: the tree's game opens through today's course and menu level.
      const at = courseGame(game.topic, game.shown);
      if (!at) return;
      if (at.course === 'small')
        maths.start({
          size,
          small: true,
          level: engineLevel(SMALL_MATH_LEVELS, at.shown)!,
        });
      else if (at.course === 'math') maths.start({ level: at.shown as Level, size, small: false });
      else if (at.course === 'logic') logic.start({ level: at.shown as LogicMenuLevel, size });
      else if (at.course === 'english') english.start({ level: at.shown as EnglishLevel, size });
      else search.start({ level: at.shown as SearchLevel, size });
    },
  });
  const { pick } = picks;
  // Words levels 1-2 (listen and choose) and level 3 (listen and write); the write state's
  // keyboard effect stays App's first effect.
  const listenState = useListenState();
  const writeState = useWriteState();
  // SCRUM-399: Pokémon names (Memory topic; English engine levels 4-5).
  const namesState = useNamesState();
  // The word sound of the three word games (its player effect stays App's second).
  const words = useWordSound();
  // SCRUM-262: the Logic games' state (the course and its lessons: useLogicCourse below).
  const bearPathState = useBearPathState();
  const patternState = usePatternState();
  const pexesoState = usePexesoState();
  const trailState = useTrailState(); // SCRUM-417: Number trail
  // SCRUM-372/373: Pexeso with a friend (its screens and the game; useDuoLesson below), under
  // "Games for two" on the home screen (SCRUM-368: not a course). A reload during a game comes
  // back to it.
  const duoState = useDuoState();
  // SCRUM-241: Word search (the lesson itself: useSearchLesson below).
  const searchState = useSearchState();
  // Every game's state by name (one lesson runs at a time); the lesson hooks pair by the same names.
  const states = {
    maths: mathsState,
    listen: listenState,
    write: writeState,
    names: namesState,
    bearPath: bearPathState,
    patterns: patternState,
    search: searchState,
    pexeso: pexesoState,
    trail: trailState,
    duo: duoState,
  } satisfies Record<GameName, unknown>;
  // The game whose lesson is on screen. Its running lesson drives the bear, progress, Back and
  // feedback sounds; its lesson hook's `kind` the screen (lessonKind below).
  const onScreen = GAMES.find((game) => states[game].running);
  const running = onScreen ? states[onScreen].running : null;
  const active = running?.progress ?? null;
  // The lesson plays its own cues: no answer melodies, only the completion fanfare.
  const fanfareOnly = running?.sounds === 'fanfare-only';
  // Optional account (SCRUM-97). Everything works signed out; the server may be missing.
  const accountState = useAccount(() => {
    screenFocus.focusNext(true);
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
    !active && !accountScreen && !pick && !duoState.menuScreen,
    language,
    mathsState.level,
    topic ? `topic:${topic}` : subject ? `subject:${subject}` : 'choice',
  );
  const menuHeadingRef = useRef<HTMLHeadingElement>(null);
  // SCRUM-249: the dress screen open over an account form; Back closes it.
  const [closeSubView, setCloseSubView] = useState<(() => void) | null>(null);
  const onSubView = useCallback((close: (() => void) | null) => setCloseSubView(() => close), []);
  const navigate = (next: MenuPlace) => {
    screenFocus.focusNext(true);
    setSubjectSettle(null);
    setTopicSettle(null);
    setPlace(next);
  };
  // Every screen change: the new screen at the top, focus on its heading (not on first load).
  const screenFocus = useScreenFocus(
    menuHeadingRef,
    [topic ?? subject, accountScreen, !!active, pick?.screen, pick?.shownAt],
    { shownAt: duoState.shownAt, kind: duoState.screen?.kind },
  );
  useAccountLoad(accountState);
  // SCRUM-434: a signed-in player's bear look goes with a game's create/join (the account's own
  // look object, as the app bar's bear); a guest sends none (the plain bear).
  const { setLook } = duoState;
  const accountLook = account?.look ?? null;
  useEffect(() => setLook(accountLook), [setLook, accountLook]);
  const compact = useCompactPractice();
  const touch = useTouchCapability();
  const [leaveOpen, setLeaveOpen] = useState(false);
  const { hintOpen } = mathsState;
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Which window may open over which, in one place: settings or the leave question block the
  // games' own windows (maths hint, Pexeso help); all four block the leave question; settings
  // opens unless the hint or the leave question is up. Every window, also the leaderboard,
  // makes the screen under it inert (modalOpen, after the points hook).
  const blocking = settingsOpen || leaveOpen;
  const leaveBlocked = blocking || hintOpen || pexesoState.helpOpen;
  const settingsBlocked = hintOpen || leaveOpen;
  const settingsRef = useRef<HTMLButtonElement>(null);
  const {
    soundEnabled,
    soundReady,
    soundBusy,
    audioUnavailable,
    activateSound,
    toggleSound,
    resetForNewSession,
    play,
    playGrowl,
  } = useFeedbackAudio(
    fanfareOnly ? undefined : active?.feedback,
    fanfareOnly ? undefined : active?.attempts,
    active?.done,
  );
  // SCRUM-148: the leaderboard window (from the points + bar button).
  const [boardOpen, setBoardOpen] = useState(false);
  const boardTrigger = useRef<HTMLButtonElement | null>(null);
  // A lesson whose summary waits (Number trail's solved moment) is saved already (review M1).
  const finishedFirstTry = active && (active.done || running?.finished) ? active.firstTry : null;
  const {
    points,
    streak,
    showProgress,
    lessonSave,
    beginLesson,
    saveLesson,
    endLesson,
    newBadge,
    shownFrame,
    nextMultiplier,
    honey,
  } = useLessonPoints({
    account,
    accountKnown,
    finishedFirstTry,
    summaryShown: !!active?.done,
    playBadge: () => play('badge'),
  });
  // SCRUM-467/468: a honey full screen over the summary makes it inert too.
  const modalOpen = leaveBlocked || boardOpen || honey.fullOpen;
  // Presentation counter, picture demo and the start/Next prologue of every lesson run.
  const lessonRun = useLessonRun({ resetForNewSession, activateSound, beginLesson });
  const { hideDemo } = lessonRun;
  const nextRef = useRef<HTMLButtonElement>(null);
  const summaryRef = useRef<HTMLHeadingElement>(null);
  const t = copy[language];
  // Both ways out of a lesson (Back/summary and the leave dialog) end here.
  const endPractice = () => {
    endLesson();
    clearLessonStart(); // SCRUM-211: leaving a lesson removes its start time
    screenFocus.focusNext(true);
    words.stop();
    // Each game's lesson, its typed or chosen answer, planned arrows, timer and windows.
    for (const game of GAMES) states[game].end();
    hideDemo();
    // SCRUM-309: leaving a lesson or its summary ends "Bear picks a game".
    picks.end();
    // SCRUM-472 (code review M1): the level menu may appear under the finger now.
    setTopicSettle({ at: performance.now(), from: 'lesson' });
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
    // Two calls, not focus(undefined): without options the call keeps having no argument.
    if (options) summaryRef.current?.focus(options);
    else summaryRef.current?.focus();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- focus only when a lesson ends
  }, [lessonDone]);
  // Its focus effect runs here, where it ran in App.
  const maths = useMathsLesson(mathsState, {
    t,
    language,
    course,
    touch,
    blocking,
    nextRef,
    lessonRun,
    play,
  });
  // English listen focus and preload, then write focus: they run here, where they ran in App.
  const english = useEnglishCourse(
    { listen: listenState, write: writeState, names: namesState },
    { t, words, nextRef, lessonRun },
  );
  const { listen, write, names } = english;
  // The Pexeso board focus effect runs here, where it ran in App (then bear path and patterns).
  const logic = useLogicCourse(
    { pexeso: pexesoState, bearPath: bearPathState, patterns: patternState, trail: trailState },
    {
      t,
      signedIn: !!account,
      signedOut: accountKnown && !account,
      blocking,
      keysActive: !modalOpen,
      nextRef,
      lessonRun,
      play,
    },
  );
  const { pexeso, bearPath, patterns, trail } = logic;
  // SCRUM-373: the 2-player board and end screen (board focus and the points run per board).
  const duo = useDuoLesson(duoState, { t, lessonRun, play, keysActive: !modalOpen });
  // Its word preload effect runs here, where it ran in App.
  const search = useSearchLesson(searchState, {
    t,
    words,
    nextRef,
    lessonRun,
    play,
  });

  // The lesson on screen, whichever kind: one summary, one position text and one Next label.
  const lessons = { maths, listen, write, names, bearPath, patterns, search, pexeso, trail, duo };
  const lessonKind: LessonKind | null = onScreen ? lessons[onScreen].kind : null;
  // SCRUM-408 (code review M2): every game's trail (the progress bar's name and the summary's
  // eyebrow) is its topic's name; only the 2-player game, no topic's, keeps its own.
  const lessonTopic = picks.game?.topic ?? topic;
  const lessonTrail =
    onScreen === 'duo' || !lessonTopic
      ? (lessonKind?.trail ?? '')
      : t.tree.topics[lessonTopic].name;

  // The bear: from the progress, unless the game wants another face (a Pexeso miss).
  const bearRule = lessonKind?.bear;
  // The leave question (bar Back, profile, About link, browser Back) and its focus effects.
  const leave = useLeaveQuestion({
    t,
    open: leaveOpen,
    setOpen: setLeaveOpen,
    blocked: leaveBlocked,
    lessonKind,
    active,
    endPractice,
    picks,
    endDuo: duoState.end,
    closeSettings: () => setSettingsOpen(false),
    summaryRef,
    headingRef: menuHeadingRef,
  });
  const back = barBack({
    t,
    lesson: active && {
      done: active.done,
      picksGame: !!picks.game,
      label: lessonKind?.backLabel,
      end: endPractice,
      ask: () => leave.requestLeave(),
    },
    account: { screen: accountScreen, closeSubView, privacyFrom, open: openAccount },
    duoBack: duoState.menuScreen ? duoState.back : null,
    picksStop: pick ? picks.stop : null,
    // SCRUM-403: a topic's menu goes back to its subject, a subject to Home.
    menuBack: topic
      ? { label: t.account.back, onClick: () => navigate({ subject: subjectOf(topic) }) }
      : subject
        ? { label: t.account.back, onClick: () => navigate(null) }
        : null,
  });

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
      <SummaryStreak
        t={t.points}
        streak={streak}
        shown={honey.shownDays}
        frozen={honey.stillFrozen}
        drops={honey.phase === 'drops'}
        // The number pops when it switches from an old day (not from no streak).
        switched={
          !!honey.moment &&
          honey.moment.from > 0 &&
          honey.moment.from !== honey.moment.to &&
          honey.shownDays === honey.moment.to
        }
        onDropsDone={honey.onDropsDone}
      />
    ) : null;

  // Every course's menu state (a topic's menu shows its course's state for the topic's levels).
  const menus: Record<Course, MenuState<number>> = {
    small: maths.smallMenu,
    logic: logic.menu,
    wordsearch: search.menu,
    math: maths.menu,
    english: english.menu,
  };
  /** The level a topic's menu shows as chosen (its course's level; the first when another's). */
  const topicLevel = (shownTopic: Topic) =>
    topicShown(shownTopic, menus[topicCourse(shownTopic)].level) ?? 1;
  // The topic menu on show: its level and count are that topic's to remember.
  const shownMenu = topic ? menus[topicCourse(topic)] : null;
  const shownValue = shownMenu?.level;
  const shownSize = shownMenu?.size;
  useEffect(() => {
    if (!topic || shownValue === undefined || shownSize === undefined) return;
    if (topicShown(topic, shownValue) !== undefined)
      topicMemory.current[topic] = { value: shownValue, size: shownSize };
  }, [topic, shownValue, shownSize]);
  /**
   * Opens a topic's level menu with `level` chosen (an address), else with the level the topic
   * had last time (its course's level when it is one of this topic's, else its first level), and
   * the count it had (else the first count).
   */
  const openTopic = (next: Topic, level?: number) => {
    const menu = menus[topicCourse(next)];
    const own = topicShown(next, menu.level) !== undefined;
    const kept = topicMemory.current[next] ??
      (own ? { value: menu.level, size: menu.size } : null) ?? {
        value: topicValue(next, 1)!,
        size: FIRST_SIZE,
      };
    const value = (level === undefined ? undefined : topicValue(next, level)) ?? kept.value;
    if (value !== menu.level) menu.onLevelChange(value);
    if (kept.size !== menu.size) menu.onSizeChange(kept.size);
    setSubjectSettle(null);
    setTopicSettle(null);
    setPlace({ topic: next });
  };
  // SCRUM-377: the screen's web address, browser Back/Forward and the page title.
  const { accountPending } = useScreenRoutes({
    start,
    language,
    t,
    place,
    setPlace: (next) => {
      setSubjectSettle(null);
      setTopicSettle(null);
      setPlace(next);
    },
    openTopic,
    topicLevel,
    lesson: { on: !!onScreen, duo: onScreen === 'duo' },
    picks,
    duo: duoState,
    account: accountState,
    endPractice,
    focus: screenFocus,
    leaveLesson: leave.leaveLesson,
  });

  return (
    <div
      className={`app-shell ${!active && !accountScreen ? 'menu-shell' : ''} ${!active && accountScreen ? 'account-shell' : ''} ${compact && active && !active.done ? 'compact-practice' : ''}`}
    >
      {lessonKind && !lessonKind.progress.done && (
        <progress
          className="viewport-progress"
          aria-label={lessonTrail}
          max={lessonKind.progress.exercises.length}
          value={progressValue(lessonKind.progress)}
        />
      )}
      <h1 className="sr-only">Bearmatics</h1>
      <AppBar
        label={t.appBar}
        back={back}
        inert={modalOpen}
        layoutKey={`${language}:${topic ?? subject}:${pick?.screen}:${accountScreen}:${!!active}:${account?.nickname}:${duoState.screen?.kind}`}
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
        {account && streak && (
          <StreakChip t={t.points} streak={streak}>
            {/* AC13: previews only (the server has the setter); live shows nothing. */}
            <TestStreakForm streak={streak} points={points} onApplied={showProgress} />
          </StreakChip>
        )}
        {/* The same bar on every screen: in a lesson the profile asks first, like Back. */}
        <AccountButton
          t={t.account}
          account={account}
          onClick={() => leave.openProfile(() => openAccount(account ? 'profile' : 'signin'))}
        />
        <button
          ref={settingsRef}
          className="corner-button settings-button"
          type="button"
          aria-label={t.settings}
          aria-haspopup="dialog"
          aria-expanded={settingsOpen}
          onClick={() => {
            if (!settingsBlocked) setSettingsOpen(true);
          }}
        >
          <span aria-hidden="true">⚙</span>
        </button>
      </AppBar>
      <main
        ref={menuRef}
        className={`workspace ${active ? 'in-session' : ''}`}
        inert={modalOpen}
        data-engine-level={
          lessonKind && lessonRun.started
            ? `${lessonRun.started.course}:${lessonRun.started.level}`
            : undefined
        }
      >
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
              eyebrow={lessonTrail}
              finishedLabel={lessonKind.finishedLabel}
              total={lessonKind.progress.exercises.length}
              firstTry={lessonKind.progress.firstTry}
              lines={lessonKind.summaryLines}
              headingRef={summaryRef}
              time={lessonTime && lessonTimeText(lessonKind.timeCopy ?? t.lessonTime, lessonTime)}
              points={summaryPoints}
              footer={summaryFooter}
              streak={summaryStreak}
              onAgain={picks.game ? picks.nextGame : lessonKind.onAgain}
              onBack={picks.game ? picks.stopSummary : endPractice}
              againLabel={picks.game ? t.bearPicks.nextGame : lessonKind.againLabel}
              backLabel={picks.game ? t.bearPicks.stop : lessonKind.backLabel}
              backIcon={picks.game ? 'door' : 'list'}
              againPending={lessonKind.againPending}
              againHidden={lessonKind.againHidden}
              againNote={lessonKind.againNote}
            />
          ) : (
            <ShownLevelContext.Provider
              value={picks.game ? picks.game.shown : topic ? topicLevel(topic) : undefined}
            >
              {lessonKind.practice()}
            </ShownLevelContext.Provider>
          )
        ) : accountScreen ? (
          <AccountScreens
            t={t.account}
            screen={accountScreen}
            account={account}
            notice={accountNotice}
            googleReady={googleReady}
            pending={accountPending}
            headingRef={menuHeadingRef}
            onAccount={setAccount}
            onOpen={openAccount}
            onSubView={onSubView}
          />
        ) : duoState.screen && duoState.screen.kind !== 'game' ? (
          <DuoScreens
            t={t}
            screen={duoState.screen}
            shownAt={duoState.shownAt}
            code={duoState.room?.code ?? null}
            seats={duoState.room?.seats ?? null}
            you={duoState.room?.you ?? null}
            onStart={duoState.start}
            signedIn={!!account}
            headingRef={menuHeadingRef}
            keysActive={!modalOpen}
            onPexeso={duoState.openHub}
            game={duoState.game}
            onRace={duoState.openRace}
            settings={duoState.settings}
            onSettings={duoState.chooseSettings}
            onCreate={duoState.create}
            onJoin={duoState.openJoin}
            publicGame={duoState.publicGame}
            onJoinListed={duoState.joinListed}
            listedJoin={duoState.listedJoin}
            onHub={duoState.toHub}
            onDigit={duoState.typeDigit}
            onErase={duoState.erase}
            onRetry={duoState.openJoin}
            onPlayAlone={() => {
              // SCRUM-448: after a race, one-player Number trail at the room's level.
              const settings = duoState.settings;
              if ('level' in settings) {
                const level = settings.level;
                duoState.end();
                openTopic('number-trail', topicShown('number-trail', level));
                trail.start(level, false);
                return;
              }
              // Single-player Pexeso at the Logic level of the same board size: a Logic lesson
              // (its Back shows the Logic menu).
              const level = levelOfSize(settings.size);
              duoState.end();
              openTopic('matching-pairs', topicShown('matching-pairs', level));
              pexeso.start(level, false);
            }}
            onMenu={duoState.toGames}
          />
        ) : pick ? (
          pick.screen === 'next' && pick.game && picks.age !== null ? (
            <PickNextScreen
              t={t}
              game={pick.game}
              age={picks.age}
              size={picks.size}
              showSizes={!ONE_GAME_TOPICS.includes(pick.game.topic)}
              multiplier={nextMultiplier(pick.game)}
              shownAt={pick.shownAt}
              headingRef={menuHeadingRef}
              onSize={picks.chooseSize}
              onPlay={picks.play}
              onAnother={picks.another}
              onStop={picks.stop}
              onChangeAge={picks.changeAge}
              signedIn={!!account}
              signedOut={accountKnown && !account}
            />
          ) : (
            <PickAgeScreen
              t={t}
              age={picks.age}
              shownAt={pick.shownAt}
              headingRef={menuHeadingRef}
              onAge={picks.chooseAge}
            />
          )
        ) : topic && course ? (
          <LevelMenu
            t={t}
            topic={topic}
            {...topicMenu(t, topic)}
            headingRef={menuHeadingRef}
            nextMultiplier={nextMultiplier}
            settleSince={topicSettle?.at}
            settleStart={topicSettle?.from === 'card'}
            {...menus[course]}
          />
        ) : subject ? (
          <SubjectChoice
            t={t}
            subject={subject}
            headingRef={menuHeadingRef}
            settleSince={subjectSettle}
            onChoose={(next, pointer) => {
              screenFocus.focusNext(true);
              openTopic(next);
              if (pointer) setTopicSettle({ at: performance.now(), from: 'card' });
            }}
          />
        ) : (
          <CourseChoice
            t={t}
            headingRef={menuHeadingRef}
            onChoose={(next) => {
              navigate({ subject: next });
              setSubjectSettle(performance.now());
            }}
            onBearPicks={picks.open}
            onGamesForTwo={duoState.openGames}
            settleSince={picks.settleAt}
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
      <HoneyMomentScreen
        t={t.points}
        moment={honey.moment}
        open={honey.fullOpen}
        onDone={honey.onFullDone}
      />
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
          onAbout={leave.onAbout}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {maths.hint}
      {pexeso.help}
      {leave.dialog}
      {duoState.cancelAsk && (
        <DuoCancelDialog t={t} onStay={duoState.stayInRoom} onCancel={duoState.cancelGame} />
      )}
    </div>
  );
}
