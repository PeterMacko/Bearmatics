// SCRUM-377 (SCRUM-380): keeps the browser address and history in step with the screen on show.
// App says which screen is up (`route`); this hook writes it into the address and answers the
// browser's Back/Forward (`popstate`) by asking App to show that entry's screen (`onPop`).
//
// Every history entry the app writes carries a ScreenEntry (src/routing/ownMoves.ts): the screen
// key (src/routing/route.ts `screenKey`), the key of the entry below it when the app pushed it
// (null for an address opened from a link or a reload), how many app entries lie below, and for
// a window's own entry its `window` (src/routing/backWindows.ts). A new screen is written as:
//   - the same screen (level chosen, language switched)     -> replaceState
//   - the screen of the entry below (App's Back and the like) -> history.back(), so the browser's
//     Back and Forward walk the same screens as the app's Back
//   - anything on top of a window's entry (a screen change from inside a window), a lesson, or
//     an account form after signing in or out: the stale entry is stepped over with
//     history.back() and the screen is written again from the entry below (a window, a lesson
//     and a form never come back on Back or Forward); a stale form that is the first entry is
//     replaced instead
//   - any other screen change                                 -> pushState
// The first write after start replaces (the opened address is fixed in place), and so does the
// write after the browser landed on an old lesson entry (its level menu is shown); when that
// lesson's menu is the entry below, the app steps back onto it instead (no menu twice).
//
// Browser Back/Forward never adds an entry (code review fix): when the app keeps the screen (a
// window without its own entry was closed, the leave question is asked, or it is up already and
// stays up, QA383-01), it undoes the move
// with history.go() to the entry it came from, so Forward entries stay and Chrome never skips an
// entry added without a tap.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  closeTopWindow,
  closeWindowOf,
  ownsEntry,
  quietWindows,
  setWindowEntries,
  topWindowStays,
  userInput,
} from './backWindows';
import {
  currentEntry,
  entryOf,
  isLeaving,
  moving,
  ownLanding,
  resetMoves,
  setCurrentEntry,
  stillHere,
  walk,
  type ScreenEntry,
} from './ownMoves';
import { format, isLessonKey, keptSearch, parse, screenKey, type Route } from './route';

export { leavePage } from './ownMoves';
export type { ScreenEntry } from './ownMoves';

/**
 * What App answers before a browser Back/Forward changes the screen (SCRUM-381): 'show' the
 * entry's screen; 'stay' (the leave question is up): the move is undone and the screen stays;
 * 'handled': App already showed its own next screen (a lesson left like its Back), which is
 * written like a tap.
 */
export type PopAnswer = 'show' | 'stay' | 'handled';

/**
 * SCRUM-408 (code review M1): the keys of course menus the version before the menu tree wrote
 * (`course:<course>`), as the key of the screen their address opens now. A tab open across the
 * deploy still has such entries; `prevKey` values are mapped with this too.
 */
const OLD_COURSE_KEYS: Readonly<Record<string, string>> = {
  'course:small': 'home',
  'course:wordsearch': 'home',
  'course:math': 'subject:maths',
  'course:logic': 'subject:logic',
  'course:english': 'subject:english',
};

function readEntry(): ScreenEntry & { own: boolean } {
  const entry = entryOf(window.history.state);
  const route = parse(window.location.pathname, window.location.search);
  if (entry) {
    // An own entry whose key is not its address's screen (written by the old version, e.g.
    // `/en/logic/6` with `course:logic`): it shows the nearest valid screen, so it is that
    // screen's entry and is fixed in place (replaceState) instead of a push on top of it that
    // every later Back would land under. Lesson entries keep their key (they are stepped over).
    const key = screenKey(route);
    if (entry.key === key || isLessonKey(entry.key)) return { ...entry, own: true };
    const prevKey = entry.prevKey && (OLD_COURSE_KEYS[entry.prevKey] ?? entry.prevKey);
    return { ...entry, key, prevKey, own: true };
  }
  return { bearmatics: 1, key: screenKey(route), prevKey: null, depth: 0, own: false };
}

export function useScreenHistory({
  route,
  title,
  onPop,
  beforePop,
}: {
  /** The screen on show; null while the app is not ready (the opened address is not applied). */
  route: Route | null;
  /** The page title of that screen. */
  title: string;
  /** Browser Back/Forward landed on `target` (a different screen): show it. */
  onPop: (target: Route) => void;
  /** Asked first on browser Back/Forward (the leave question). */
  beforePop?: (target: Route) => PopAnswer;
}) {
  const path = route ? format(route) : null;
  const key = route ? screenKey(route) : null;
  const first = useRef(true);
  const forceReplace = useRef(false);
  // After signing in or out: which old entries are stale (stepped over by the next write).
  const stale = useRef<((key: string) => boolean) | null>(null);
  // Bumped after a popstate: the sync below runs again even when the screen did not change.
  const [tick, setTick] = useState(0);
  const latest = useRef({ route, onPop, beforePop });
  useEffect(() => {
    latest.current = { route, onPop, beforePop };
  });

  // A new app on this page: no move or About flag carried over. The About flag ends as soon as
  // the page shows it is still here: a tap, a key, a popstate or pageshow (the About page did
  // not load, or it was opened in a new tab, or the page came back from the browser cache).
  useEffect(() => {
    const again = () => setTick((n) => n + 1);
    resetMoves({ onLate: again, onBackHere: again });
    // StrictMode runs this again after the first write: windows keep adding entries.
    if (!first.current) setWindowEntries(true);
    const input = () => {
      userInput();
      stillHere();
    };
    window.addEventListener('pageshow', stillHere);
    window.addEventListener('pointerdown', input, true);
    window.addEventListener('keydown', input, true);
    window.addEventListener('click', userInput, true);
    return () => {
      resetMoves(null);
      setWindowEntries(false);
      window.removeEventListener('pageshow', stillHere);
      window.removeEventListener('pointerdown', input, true);
      window.removeEventListener('keydown', input, true);
      window.removeEventListener('click', userInput, true);
    };
  }, []);

  useEffect(() => {
    if (path === null || key === null || moving() || isLeaving()) return;
    const entry = readEntry();
    setCurrentEntry(entry.own ? entry : null);
    const url = `${path}${keptSearch(window.location.search)}`;
    const here = window.location.pathname === path && entry.own;
    if (here && !first.current) {
      // The entry already shows this screen: nothing to write, and no replace is left pending
      // for the next screen change (QA383-02).
      stale.current = null;
      forceReplace.current = false;
      return;
    }
    const write = (push: boolean, next: ScreenEntry) => {
      if (push) window.history.pushState(next, '', url);
      else window.history.replaceState(next, '', url);
      setCurrentEntry(next);
    };
    const replace = (prevKey: string | null, depth: number, windowId?: number) =>
      write(false, {
        bearmatics: 1,
        key,
        prevKey,
        depth,
        ...(windowId === undefined ? {} : { window: windowId }),
      });
    const redo = first.current || forceReplace.current;
    const over = entry.own && entry.depth > 0;
    // A window's entry under a new screen (a screen change from inside the window), or after a
    // reload: step over it; the screen is written from the entry below.
    if (over && entry.window !== undefined && (first.current || key !== entry.key)) {
      walk(-1);
      return;
    }
    // A reloaded lesson (or Forward into an ended one) whose menu is the entry below: back onto
    // that menu entry instead of a second entry for the same menu. That entry already says the
    // menu's own place (its prevKey and depth): the replace asked for is done by the step, so
    // the next screen change is written like any other (QA383-02: a replace left pending here
    // turned the app's Back on that menu into a replace, a second Home entry).
    if (redo && over && isLessonKey(entry.key) && entry.prevKey === key) {
      forceReplace.current = false;
      walk(-1);
      return;
    }
    if (redo || key === entry.key) replace(entry.prevKey, entry.depth, entry.window);
    else if (key === entry.prevKey) walk(-1);
    else if (
      over &&
      entry.prevKey !== null &&
      (isLessonKey(entry.key) || stale.current?.(entry.key))
    ) {
      // Step over the stale entry; on landing this runs again from the entry below.
      walk(-1);
      return;
    } else if (isLessonKey(entry.key) || (entry.own && stale.current?.(entry.key)))
      // A lesson or a stale form that cannot be stepped over (the first entry): replaced.
      replace(entry.prevKey, entry.depth);
    else write(true, { bearmatics: 1, key, prevKey: entry.key, depth: entry.depth + 1 });
    first.current = false;
    forceReplace.current = false;
    stale.current = null;
    setWindowEntries(true);
  }, [path, key, tick]);

  useEffect(() => {
    document.title = title;
  }, [title]);

  useEffect(() => {
    const onPopState = () => {
      const from = currentEntry();
      const to = entryOf(window.history.state);
      setCurrentEntry(to);
      if (ownLanding(window.history.state)) {
        setTick((n) => n + 1);
        return;
      }
      stillHere();
      // Undo the user's move: back to the entry it came from (no new entry).
      const undo = () => {
        const delta = (from?.depth ?? 0) - (to?.depth ?? 0);
        walk(delta === 0 ? 1 : delta);
      };
      // The leave question is up (QA383-01): Back or Forward is undone and the question stays
      // (from its own entry too); only its buttons and Escape answer it.
      if (topWindowStays()) {
        undo();
        return;
      }
      // Back from a window's own entry: that window closes, the screen stays (its address is
      // written again: a level chosen under the window was written into the window's entry).
      if (from?.window !== undefined && closeWindowOf(from.window)) {
        setTick((n) => n + 1);
        return;
      }
      // A window entry whose window is closed (Forward after closing it): step back past it.
      if (to?.window !== undefined && !ownsEntry(to.window)) {
        walk(-1);
        return;
      }
      const { route: shown, onPop: show, beforePop: ask } = latest.current;
      if (!shown) return;
      // A window with no entry of its own (opened by a browser Back, or with none to add): it
      // closes and the screen stays.
      if (closeTopWindow()) {
        undo();
        return;
      }
      const target = parse(window.location.pathname, window.location.search);
      // The same screen (a fragment change, or an entry in the other language): nothing to show.
      if (format({ ...target, language: shown.language }) === format(shown)) {
        setTick((n) => n + 1);
        return;
      }
      quietWindows(); // the leave question opened now has no entry of its own
      const answer = ask ? ask(target) : 'show';
      if (answer === 'stay') {
        undo();
        return;
      }
      // An old lesson entry (Forward after its summary): its level menu, address fixed in place.
      if (answer === 'show' && isLessonKey(screenKey(target))) forceReplace.current = true;
      if (answer === 'show') show(target);
      setTick((n) => n + 1);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  /** The next screen change replaces the entry (address redirects: profile -> sign in). */
  const replaceNext = useCallback(() => {
    forceReplace.current = true;
  }, []);
  /**
   * After signing in or out: entries whose key `isStale` (the account forms, the profile) are
   * stepped over by the next screen change, so Back never shows them again.
   */
  const dropStale = useCallback((isStale: (key: string) => boolean) => {
    stale.current = isStale;
  }, []);
  return { replaceNext, dropStale };
}
