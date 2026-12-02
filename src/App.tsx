import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { copy, type Language } from './i18n';
import Bear from './Bear';
import { useCompactPractice, useTouchCapability } from './useCompactPractice';
import CourseChoice from './CourseChoice';
import LevelMenu from './LevelMenu';
import AppBar, { type BarBack } from './AppBar';
import SummaryView from './SummaryView';
import { clearLessonStart, lessonTimeText, measureLessonTime } from './lessonTime';
import type { LessonKind } from './lesson/types';
import { useLessonRun } from './lesson/useLessonRun';
import { useSearchLesson, useSearchState } from './wordsearch/useSearchLesson';
import { useMenuLayout } from './useMenuLayout';
import { COURSE_MENU, type MenuState } from './courseMenus';
import { engineLevel, SMALL_MATH_LEVELS, type Course } from './courses';
import { useWordSound } from './english/wordPlayer';
import { useEnglishCourse } from './english/useEnglishCourse';
import { useListenState } from './english/useListenLesson';
import { useWriteState } from './english/useWriteLesson';
import { useFeedbackAudio } from './useFeedbackAudio';
import { useMathsLesson, useMathsState } from './math/useMathsLesson';
import { useLogicCourse } from './logic/useLogicCourse';
import { usePatternState } from './logic/usePatternLesson';
import { useBearPathState } from './logic/useBearPathLesson';
import { usePexesoState } from './logic/usePexesoLesson';
import { levelOfSize, useDuoState } from './duo/useDuoState';
import { useDuoLesson } from './duo/useDuoLesson';
import DuoScreens from './duo/DuoScreens';
import { isPexesoLevel } from './logic/pexeso';
import { PickAgeScreen, PickNextScreen } from './bearPicks/BearPicksScreens';
import { useBearPicks } from './bearPicks/useBearPicks';
import { AccountButton } from './AccountButton';
import LeaveDialog from './LeaveDialog';
import LeaderboardDialog from './progress/LeaderboardDialog';
import StreakOffer from './progress/StreakOffer';
import SettingsDialog from './SettingsDialog';
import AccountScreens from './account/AccountScreens';
import { useAccount, useAccountLoad } from './account/useAccount';
import StreakChip from './progress/StreakChip';
import SummaryStreak from './progress/SummaryStreak';
import BadgeButton from './progress/BadgeButton';
import SummaryPoints, { SignInHint } from './progress/SummaryPoints';
import { staticFrame } from './progress/animation';
import { useLessonPoints } from './progress/useLessonPoints';
import { bearMood, hasProgress, progressValue } from './session';
import type { Route } from './routing/route';
import { useScreenRoutes } from './routing/useScreenRoutes';

// Every game, in the order the lessons are ended on the way out (and looked for on screen).
const GAMES = [
  'maths',
  'listen',
  'write',
  'bearPath',
  'patterns',
  'search',
  'pexeso',
  'duo',
] as const;
type GameName = (typeof GAMES)[number];

/**
 * `startRoute`: the screen address the app was opened with (SCRUM-377, main.tsx); without one the
 * app opens Home in `startLanguage`.
 */
export default function App({
  startLanguage = 'en',
  startRoute,
}: { startLanguage?: Language; startRoute?: Route } = {}) {
  const start = startRoute ?? { language: startLanguage, screen: { name: 'home' } };
  const [language, setLanguage] = useState<Language>(start.language);
  // Maths and Small maths (the lesson itself: useMathsLesson below).
  const mathsState = useMathsState();
  // Course screen state: null is the course choice. Nothing is stored between visits.
  const [course, setCourse] = useState<Course | null>(null);
  // SCRUM-309 "Bear picks a game": random games that suit the child's age, one after another
  // (its inputs run on taps only).
  const picks = useBearPicks({
    onScreenChange: () => {
      focusMenuHeading.current = true;
    },
    endPractice: () => endPractice(),
    startGame: (game, size) => {
      if (game.course === 'small')
        maths.start({
          size,
          small: true,
          level: engineLevel(SMALL_MATH_LEVELS, game.shown)!,
        });
      else if (game.course === 'math') maths.start({ level: game.shown, size, small: false });
      else if (game.course === 'logic') logic.start({ level: game.shown, size });
      else if (game.course === 'english') english.start({ level: game.shown, size });
      else search.start({ level: game.shown, size });
    },
  });
  const { pick } = picks;
  // English levels 1-2 (listen and choose) and level 3 (listen and write); the write state's
  // keyboard effect stays App's first effect.
  const listenState = useListenState();
  const writeState = useWriteState();
  // The word sound of the three word games (its player effect stays App's second).
  const words = useWordSound();
  // SCRUM-262: the Logic games' state (the course and its lessons: useLogicCourse below).
  const bearPathState = useBearPathState();
  const patternState = usePatternState();
  const pexesoState = usePexesoState();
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
    bearPath: bearPathState,
    patterns: patternState,
    search: searchState,
    pexeso: pexesoState,
    duo: duoState,
  } satisfies Record<GameName, unknown>;
  // The game whose lesson is on screen. Its running lesson drives the bear, progress, Back and
  // feedback sounds; its lesson hook's `kind` the screen (lessonKind below).
  const onScreen = GAMES.find((game) => states[game].running);
  const running = onScreen ? states[onScreen].running : null;
  const active = running?.progress ?? null;
  // The lesson plays its own cues: no answer melodies, only the completion fanfare.
  const fanfareOnly = running?.sounds === 'fanfare-only';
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
    !active && !accountScreen && !pick && !duoState.menuScreen,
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
  // Which window may open over which, in one place: settings or the leave question block the
  // games' own windows (maths hint, Pexeso help); all four block the leave question; settings
  // opens unless the hint or the leave question is up. Every window, also the leaderboard and
  // the streak offer, makes the screen under it inert (modalOpen, after the points hook).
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
  } = useLessonPoints({
    account,
    accountKnown,
    finishedFirstTry,
    playBadge: () => play('badge'),
  });
  const modalOpen = leaveBlocked || offerOpen || boardOpen;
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
    focusMenuHeading.current = true;
    words.stop();
    // Each game's lesson, its typed or chosen answer, planned arrows, timer and windows.
    for (const game of GAMES) states[game].end();
    hideDemo();
    // SCRUM-309: leaving a lesson or its summary ends "Bear picks a game".
    picks.end();
  };
  // What to open after leaving a lesson (the profile button asks like Back, then opens it).
  const afterLeave = useRef<(() => void) | null>(null);
  const requestLeave = (then: (() => void) | null = null) => {
    if (leaveBlocked) return;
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
    { listen: listenState, write: writeState },
    { t, words, nextRef, lessonRun },
  );
  const { listen, write } = english;
  // The Pexeso board focus effect runs here, where it ran in App (then bear path and patterns).
  const logic = useLogicCourse(
    { pexeso: pexesoState, bearPath: bearPathState, patterns: patternState },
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
  const { pexeso, bearPath, patterns } = logic;
  // SCRUM-373: the 2-player board and end screen (board focus and the points run per board).
  const duo = useDuoLesson(duoState, { t, lessonRun, play });
  // The duo screens are screens too: each change starts at the top with focus on its heading
  // (the board's own focus is useDuoLesson's; leaving the game list shows the home screen).
  const duoShown = duoState.shownAt;
  const duoScreenKind = duoState.screen?.kind;
  useEffect(() => {
    if (!duoShown || duoScreenKind === 'game') return;
    window.scrollTo(0, 0);
    menuHeadingRef.current?.focus({ preventScroll: true });
  }, [duoShown, duoScreenKind]);
  // Its word preload effect runs here, where it ran in App.
  const search = useSearchLesson(searchState, {
    t,
    words,
    nextRef,
    lessonRun,
    play,
  });

  // The lesson on screen, whichever kind: one summary, one position text and one Next label.
  const lessons = { maths, listen, write, bearPath, patterns, search, pexeso, duo };
  const lessonKind: LessonKind | null = onScreen ? lessons[onScreen].kind : null;

  // The bear: from the progress, unless the game wants another face (a Pexeso miss).
  const bearRule = lessonKind?.bear;
  // A lesson in progress (not its summary): the bar shows no profile, so a child cannot leave
  // the lesson by mistake (SCRUM-133). Back still asks before leaving.
  const inLesson = !!active && !active.done;
  // SCRUM-368 review: a 2-player game can end under the leave question (the friend left, or found
  // the last pair). The question is about a lesson that is gone: close it (and forget its
  // follow-up), then give focus to the screen that replaced the lesson.
  const leaveGone = leaveOpen && !inLesson;
  const refocusAfterLeave = useRef(false);
  useEffect(() => {
    if (!leaveGone) return;
    afterLeave.current = null;
    refocusAfterLeave.current = true;
    setLeaveOpen(false);
  }, [leaveGone]);
  // After the dialog's own focus return (its cleanup runs first, in the same commit).
  useEffect(() => {
    if (leaveOpen || !refocusAfterLeave.current) return;
    refocusAfterLeave.current = false;
    window.scrollTo(0, 0);
    (summaryRef.current ?? menuHeadingRef.current)?.focus({ preventScroll: true });
  }, [leaveOpen]);
  const back: BarBack | null = active
    ? {
        // SCRUM-309: a "Bear picks a game" lesson goes back to the course choice.
        // SCRUM-368: the 2-player game goes back to the game list ("Choose a game").
        label: picks.game ? t.backToCourses : (lessonKind?.backLabel ?? t.back),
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
      : duoState.menuScreen
        ? { label: t.account.back, onClick: duoState.back }
        : pick
          ? { label: t.backToCourses, onClick: picks.stop }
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

  // Every course menu: the course's registry entry, its state and the next-play multipliers.
  const menus: Record<Course, MenuState<number>> = {
    small: maths.smallMenu,
    logic: logic.menu,
    wordsearch: search.menu,
    math: maths.menu,
    english: english.menu,
  };
  // SCRUM-377: the screen's web address, browser Back/Forward and the page title.
  const { accountPending, leaveApp } = useScreenRoutes({
    start,
    language,
    t,
    course,
    setCourse,
    menus,
    lesson: { on: !!onScreen, duo: onScreen === 'duo' },
    picks,
    duo: duoState,
    account: accountState,
    endPractice,
    focus: (on) => {
      focusMenuHeading.current = on;
    },
  });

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
        layoutKey={`${language}:${course}:${pick?.screen}:${accountScreen}:${!!active}:${account?.nickname}:${duoState.screen?.kind}`}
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
              picks.end(); // the profile ends "Bear picks a game" like Stop (no lesson left)
              duoState.end(); // and leaves a waiting 2-player room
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
            if (!settingsBlocked) setSettingsOpen(true);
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
              onAgain={picks.game ? picks.nextGame : lessonKind.onAgain}
              onBack={picks.game ? picks.stopSummary : endPractice}
              againLabel={picks.game ? t.bearPicks.nextGame : undefined}
              backLabel={picks.game ? t.bearPicks.stop : lessonKind.backLabel}
              backIcon={picks.game ? 'door' : 'list'}
              againPending={lessonKind.againPending}
              againNote={lessonKind.againNote}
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
            size={duoState.size}
            code={duoState.room?.code ?? null}
            signedIn={!!account}
            headingRef={menuHeadingRef}
            keysActive={!modalOpen}
            onPexeso={duoState.openHub}
            onSize={duoState.setSize}
            onCreate={duoState.create}
            onJoin={duoState.openJoin}
            onDigit={duoState.typeDigit}
            onErase={duoState.erase}
            onRetry={duoState.openJoin}
            onPlayAlone={() => {
              // Single-player Pexeso at the Logic level of the same board size: a Logic lesson
              // (its Back shows the Logic menu).
              const level = levelOfSize(duoState.size);
              duoState.end();
              setCourse('logic');
              logic.menu.onLevelChange(level);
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
              showSizes={!(pick.game.course === 'logic' && isPexesoLevel(pick.game.shown))}
              multiplier={nextMultiplier({ course: pick.game.course, level: pick.game.shown })}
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
        ) : course ? (
          <LevelMenu
            t={t}
            {...COURSE_MENU[course](t)}
            headingRef={menuHeadingRef}
            nextMultiplier={(shown) => nextMultiplier({ course, level: shown })}
            {...menus[course]}
          />
        ) : (
          <CourseChoice
            t={t}
            headingRef={menuHeadingRef}
            onChoose={navigate}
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
      {offerOpen && offer && (
        <StreakOffer
          t={t.points}
          offer={offer.offer}
          points={offer.points}
          onAnswered={showProgress}
          onWarm={() => {
            setWarming(true);
            play('badge');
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
              leaveApp(); // SCRUM-377: a history write now would cancel the link
              clearLessonStart(); // leaving for the About page leaves the lesson too
              duoState.end(); // and a 2-player room (a reload must not come back to it)
              return;
            }
            event.preventDefault();
            const href = event.currentTarget.href;
            setSettingsOpen(false);
            afterLeave.current = () => {
              leaveApp();
              window.location.assign(href);
            };
            setLeaveOpen(true);
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {maths.hint}
      {pexeso.help}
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
            if (picks.game) picks.settle();
            endPractice();
            afterLeave.current?.();
            afterLeave.current = null;
          }}
        />
      )}
    </div>
  );
}
