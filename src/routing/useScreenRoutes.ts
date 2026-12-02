// SCRUM-377 (SCRUM-380): App's screens as addresses. Which screen App shows is read from its state
// (the same order App renders them in); an address (opened link, reload, browser Back/Forward)
// is shown by calling the same actions the app's own taps call. useScreenHistory does the rest.
import { useLayoutEffect, useRef, useState } from 'react';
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
import { useScreenHistory } from './useScreenHistory';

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
  /** Whether the next screen's heading takes focus (App's screen-change effect). */
  focus: (on: boolean) => void;
}) {
  const { account, accountKnown, accountScreen, openAccount } = accountState;
  // An account address waits for the account (neutral screen, no flash of the wrong form).
  const [accountPending, setAccountPending] = useState(false);
  // The opened address is applied before the first paint; addresses are written after that.
  const [ready, setReady] = useState(false);
  // Courses whose level came from an address: their level stays in the address, also level 1.
  const [named, setNamed] = useState<ReadonlySet<Course>>(new Set());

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
      return level === COURSE_LEVELS[course][0] && !named.has(course)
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
    const named = address.screen.name === 'course';
    const s = openable(address).screen;
    if (lesson.on) endPractice();
    const toAccount = s.name in ACCOUNT_SCREEN;
    const toDuo = s.name === 'games-for-two' || s.name === 'pexeso';
    const toPicks = s.name === 'bear-picks' || s.name === 'bear-picks-play';
    if (!toAccount && accountScreen) openAccount(null);
    if (!toDuo && duo.screen) duo.end();
    if (!toPicks && picks.pick) picks.end();
    switch (s.name) {
      case 'home':
        focus(true);
        setCourse(null);
        break;
      case 'course':
      case 'lesson':
        focus(true);
        setCourse(s.course);
        if (s.level !== undefined) {
          const chosen = s.course;
          if (named) setNamed((before) => new Set(before).add(chosen));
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

  const { replaceNext, leave } = useScreenHistory({
    route: ready ? route : null,
    title: title(route, t),
    onPop: (target) => show(target, replaceNext),
  });

  // The opened address, once, before the first paint (no flash of Home); no heading focus on
  // load, as before.
  const started = useRef(false);
  useLayoutEffect(() => {
    if (started.current) return;
    started.current = true;
    if (start.screen.name !== 'home') show(start, replaceNext);
    focus(false);
    setReady(true);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once, with the start address
  }, []);

  // An account address opened before the account was known: correct it now (replace).
  useLayoutEffect(() => {
    if (!accountPending || !accountKnown) return;
    setAccountPending(false);
    if (accountScreen === 'profile' && !account) {
      replaceNext();
      openAccount('signin');
    } else if ((accountScreen === 'signin' || accountScreen === 'signup') && account) {
      replaceNext();
      openAccount('profile');
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- when the account becomes known
  }, [accountPending, accountKnown]);

  return {
    accountPending: accountPending && !accountKnown,
    /** Call before leaving the app for another page (the About link). */
    leaveApp: leave,
  };
}
