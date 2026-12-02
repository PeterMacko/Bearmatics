// SCRUM-377 (SCRUM-380): App's screens as addresses. Which screen App shows is read from its state
// (the same order App renders them in); an address (opened link, reload, browser Back/Forward)
// is shown by calling the same actions the app's own taps call. useScreenHistory does the rest.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AccountScreen } from '../account/AccountScreens';
import type { useAccount } from '../account/useAccount';
import type { useBearPicks } from '../bearPicks/useBearPicks';
import type { MenuState } from '../courseMenus';
import { engineLevel, shownLevel, SMALL_MATH_LEVELS, type Course } from '../courses';
import type { DuoState } from '../duo/useDuoState';
import type { Copy, Language } from '../i18n';
import type { Level } from '../math/engine';
import {
  COURSE_LEVELS,
  openable,
  title,
  type AccountRoute,
  type Route,
  type Screen,
} from './route';
import type { ScreenFocus } from './useScreenFocus';
import { useScreenHistory, type PopAnswer } from './useScreenHistory';

const ACCOUNT_ROUTE: Record<AccountScreen, AccountRoute> = {
  signin: 'sign-in',
  signup: 'sign-up',
  profile: 'profile',
  privacy: 'privacy',
  // The Google completion screen has no own address: it keeps the sign-in one.
  'google-new': 'sign-in',
};
const ACCOUNT_SCREEN: Record<AccountRoute, AccountScreen> = {
  'sign-in': 'signin',
  'sign-up': 'signup',
  profile: 'profile',
  privacy: 'privacy',
};

/** Entries that are stale after signing in or out (SCRUM-381): the forms and the profile. */
const STALE_AFTER_SIGN_IN_OUT = new Set(['sign-in', 'sign-up', 'profile']);

/** The level number a course menu shows for its level state (Small maths: engine 0/8/9). */
const shownOf = (course: Course, level: number) =>
  course === 'small' ? shownLevel(SMALL_MATH_LEVELS, level as Level) : level;

export function useScreenRoutes({
  start,
  language,
  t,
  course,
  setCourse,
  menus,
  lesson,
  picks,
  duo,
  account: accountState,
  endPractice,
  focus,
  leaveLesson,
}: {
  /** The address the app was opened with (main.tsx); a lesson address opens its level menu. */
  start: Route;
  language: Language;
  t: Copy;
  course: Course | null;
  setCourse: (course: Course | null) => void;
  menus: Record<Course, MenuState<number>>;
  /** A lesson (or its summary) is on screen; `duo`: the 2-player game. */
  lesson: { on: boolean; duo: boolean };
  picks: ReturnType<typeof useBearPicks>;
  duo: DuoState;
  account: ReturnType<typeof useAccount>;
  /** App's way out of a lesson. */
  endPractice: () => void;
  /** Whether the next screen's heading takes focus (App's screen-change effects). */
  focus: ScreenFocus;
  /**
   * Browser Back/Forward in a lesson or its summary (SCRUM-381): App asks the leave question
   * ('stay') or leaves like its own Back ('handled').
   */
  leaveLesson: () => PopAnswer;
}) {
  const { account, accountKnown, accountScreen, openAccount } = accountState;
  // An account address waits for the account (neutral screen, no flash of the wrong form).
  const [accountPending, setAccountPending] = useState(false);
  // The opened address is applied before the first paint; addresses are written after that.
  const [ready, setReady] = useState(false);
  // The course menu whose level came from an address: its level stays in the address, also the
  // menu's own first level, until the menu is left (code review: the same rule as the default
  // level after that; a later visit writes `/en/logic` again).
  const [named, setNamed] = useState<Course | null>(null);
  useEffect(() => {
    if (named !== null && course !== named) setNamed(null);
  }, [course, named]);

  const screen = ((): Screen => {
    if (lesson.on) {
      if (picks.game) return { name: 'bear-picks-play' };
      if (lesson.duo) return { name: 'pexeso' };
      if (course) return { name: 'lesson', course, level: shownOf(course, menus[course].level) };
    }
    if (accountScreen) return { name: ACCOUNT_ROUTE[accountScreen] };
    // Every Pexeso-with-a-friend screen past the game list keeps the Pexeso address.
    if (duo.screen) return { name: duo.screen.kind === 'games' ? 'games-for-two' : 'pexeso' };
    if (picks.pick) return { name: 'bear-picks' };
    if (course) {
      const level = shownOf(course, menus[course].level);
      // The first level is the menu's own choice: only another one (or one from an address) is
      // in the address.
      return level === COURSE_LEVELS[course][0] && named !== course
        ? { name: 'course', course }
        : { name: 'course', course, level };
    }
    return { name: 'home' };
  })();
  const route: Route = { language, screen };

  /** Opens an account screen from an address (profile needs an account, the forms none). */
  const openAccountAddress = (wanted: AccountScreen, replaceNext: () => void) => {
    if (!accountKnown) {
      setAccountPending(true);
      openAccount(wanted);
    } else if (wanted === 'profile' && !account) {
      replaceNext();
      openAccount('signin');
    } else if ((wanted === 'signin' || wanted === 'signup') && account) {
      replaceNext();
      openAccount('profile');
    } else openAccount(wanted);
  };

  /** Shows the screen of an address with the app's own actions. */
  const show = (address: Route, replaceNext: () => void) => {
    // A lesson address opens its level menu; only a menu address keeps level 1 in the address.
    const fromMenu = address.screen.name === 'course';
    const s = openable(address).screen;
    // Focus and scroll move only when the screen really changes (not between two levels of the
    // menu on show, code review L6): a flag left set would scroll the next lesson start.
    const sameScreen =
      !lesson.on &&
      ((s.name === 'home' && screen.name === 'home') ||
        (s.name === 'course' && screen.name === 'course' && screen.course === s.course));
    if (lesson.on) endPractice();
    const toAccount = s.name in ACCOUNT_SCREEN;
    const toDuo = s.name === 'games-for-two' || s.name === 'pexeso';
    const toPicks = s.name === 'bear-picks' || s.name === 'bear-picks-play';
    if (!toAccount && accountScreen) openAccount(null);
    if (!toDuo && duo.screen) duo.end();
    if (!toPicks && picks.pick) picks.end();
    switch (s.name) {
      case 'home':
        focus.focusNext(!sameScreen);
        setCourse(null);
        break;
      case 'course':
      case 'lesson':
        focus.focusNext(!sameScreen);
        setCourse(s.course);
        if (fromMenu) setNamed(s.level !== undefined ? s.course : null);
        if (s.level !== undefined) {
          const menu = menus[s.course];
          menu.onLevelChange(
            s.course === 'small' ? engineLevel(SMALL_MATH_LEVELS, s.level)! : s.level,
          );
        }
        break;
      case 'bear-picks':
      case 'bear-picks-play':
        if (!picks.pick || lesson.on) picks.open();
        break;
      case 'games-for-two':
        duo.toGames();
        break;
      case 'pexeso':
        duo.openHub();
        break;
      default:
        openAccountAddress(ACCOUNT_SCREEN[s.name], replaceNext);
    }
  };

  const { replaceNext, dropStale } = useScreenHistory({
    route: ready ? route : null,
    title: title(route, t),
    onPop: (target) => show(target, replaceNext),
    // A lesson asks or leaves (open windows are closed by the history hook first).
    beforePop: () => (lesson.on ? leaveLesson() : 'show'),
  });

  // Signed in, signed out or deleted (SCRUM-381): the next screen steps over the old forms and
  // the profile, so walking Back never shows a form (or a profile) again.
  const signedIn = accountKnown ? !!account : null;
  const signedBefore = useRef(signedIn);
  useLayoutEffect(() => {
    if (signedBefore.current !== null && signedIn !== signedBefore.current)
      dropStale((key) => STALE_AFTER_SIGN_IN_OUT.has(key));
    signedBefore.current = signedIn;
  }, [signedIn, dropStale]);

  // The opened address, once, before the first paint (no flash of Home); no heading focus on
  // load, as before.
  const started = useRef(false);
  useLayoutEffect(() => {
    if (started.current) return;
    started.current = true;
    if (start.screen.name !== 'home') show(start, replaceNext);
    focus.focusNext(false);
    // SCRUM-381: a Games for two address takes no focus on load either (like every screen).
    const duoStart = start.screen.name === 'games-for-two' || start.screen.name === 'pexeso';
    if (duoStart) focus.quietDuo();
    setReady(true);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once, with the start address
  }, []);

  // An account address opened before the account was known: correct it now (replace).
  useLayoutEffect(() => {
    if (!accountPending || !accountKnown) return;
    setAccountPending(false);
    // No heading focus or scroll for this correction (code review L5): like every screen opened
    // from an address, the corrected one keeps focus where the browser put it.
    if (accountScreen === 'profile' && !account) {
      replaceNext();
      openAccount('signin');
      focus.focusNext(false);
    } else if ((accountScreen === 'signin' || accountScreen === 'signup') && account) {
      replaceNext();
      openAccount('profile');
      focus.focusNext(false);
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- when the account becomes known
  }, [accountPending, accountKnown]);

  return { accountPending: accountPending && !accountKnown };
}
