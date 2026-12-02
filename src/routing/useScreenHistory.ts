// SCRUM-377 (SCRUM-380): keeps the browser address and history in step with the screen on show.
// App says which screen is up (`route`); this hook writes it into the address and answers the
// browser's Back/Forward (`popstate`) by asking App to show that entry's screen (`onPop`).
//
// Every history entry the app writes carries `{ bearmatics: 1, key, prevKey, depth }`: the screen
// key (src/routing/route.ts `screenKey`), the key of the entry below it when the app pushed it
// (null for an address opened from a link or a reload) and how many app entries lie below. A new
// screen is written as:
//   - the same screen (level chosen, language switched)     -> replaceState
//   - the screen of the entry below (App's Back and the like) -> history.back(), so the browser's
//     Back and Forward walk the same screens as the app's Back
//   - anything after a lesson (it cannot be opened again)     -> replaceState
//   - any other screen change                                 -> pushState
// The first write after start always replaces (the opened address is fixed in place).
import { useCallback, useEffect, useRef, useState } from 'react';
import { format, isLessonKey, keptSearch, parse, screenKey, type Route } from './route';

/** What the app keeps in `history.state` for each of its entries. */
export type ScreenEntry = Readonly<{
  bearmatics: 1;
  key: string;
  prevKey: string | null;
  depth: number;
}>;

/** Waiting longer than this for our own history.back() to land gives up (writes again). */
export const BACK_WAIT_MS = 1000;
/** How long the app writes no history while another page (About) loads. */
export const LEAVE_WAIT_MS = 3000;

function readEntry(): ScreenEntry & { own: boolean } {
  const state = window.history.state as Partial<ScreenEntry> | null;
  if (state?.bearmatics === 1 && typeof state.key === 'string')
    return {
      bearmatics: 1,
      key: state.key,
      prevKey: state.prevKey ?? null,
      depth: state.depth ?? 0,
      own: true,
    };
  const route = parse(window.location.pathname, window.location.search);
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
  /**
   * Asked first on browser Back/Forward (SCRUM-381 plugs in here: the leave question, open
   * windows). Return false to stay: the current screen is written back as a new entry.
   */
  beforePop?: (target: Route) => boolean;
}) {
  const path = route ? format(route) : null;
  const key = route ? screenKey(route) : null;
  // Our own history.back() is on its way (its popstate only confirms the screen App shows).
  const pending = useRef<number | null>(null);
  const first = useRef(true);
  const forceReplace = useRef(false);
  // The app is leaving for another page (About): writing history now would cancel that.
  const left = useRef(false);
  // Bumped after a popstate: the sync below runs again even when the screen did not change.
  const [tick, setTick] = useState(0);
  const latest = useRef({ route, onPop, beforePop });
  useEffect(() => {
    latest.current = { route, onPop, beforePop };
  });

  useEffect(() => {
    if (path === null || key === null || pending.current !== null || left.current) return;
    const entry = readEntry();
    const url = `${path}${keptSearch(window.location.search)}`;
    const here = window.location.pathname === path && entry.own;
    if (here && !first.current) return;
    const replace = (prevKey: string | null, depth: number) =>
      window.history.replaceState(
        { bearmatics: 1, key, prevKey, depth } satisfies ScreenEntry,
        '',
        url,
      );
    if (first.current || forceReplace.current || key === entry.key)
      replace(entry.prevKey, entry.depth);
    else if (key === entry.prevKey) {
      pending.current = window.setTimeout(() => {
        pending.current = null;
        setTick((n) => n + 1);
      }, BACK_WAIT_MS);
      window.history.back();
    } else if (isLessonKey(entry.key)) replace(entry.prevKey, entry.depth);
    else
      window.history.pushState(
        { bearmatics: 1, key, prevKey: entry.key, depth: entry.depth + 1 } satisfies ScreenEntry,
        '',
        url,
      );
    first.current = false;
    forceReplace.current = false;
  }, [path, key, tick]);

  useEffect(() => {
    document.title = title;
  }, [title]);

  useEffect(() => {
    const onPopState = () => {
      if (pending.current !== null) {
        window.clearTimeout(pending.current);
        pending.current = null;
        setTick((n) => n + 1);
        return;
      }
      const { route: shown, onPop: show, beforePop: ask } = latest.current;
      if (!shown) return;
      const target = parse(window.location.pathname, window.location.search);
      // The same screen (a fragment change, or an entry in the other language): nothing to show.
      if (format({ ...target, language: shown.language }) === format(shown)) {
        setTick((n) => n + 1);
        return;
      }
      if (ask && !ask(target)) {
        const entry = readEntry();
        window.history.pushState(
          {
            bearmatics: 1,
            key: screenKey(shown),
            prevKey: entry.key,
            depth: entry.depth + 1,
          } satisfies ScreenEntry,
          '',
          `${format(shown)}${keptSearch(window.location.search)}`,
        );
        return;
      }
      show(target);
      setTick((n) => n + 1);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (pending.current !== null) window.clearTimeout(pending.current);
      pending.current = null;
    };
  }, []);

  /** The next screen change replaces the entry (address redirects: profile -> sign in). */
  const replaceNext = useCallback(() => {
    forceReplace.current = true;
  }, []);
  /**
   * The page is being left (a link to the About page): no history writes for a moment. Should
   * the page stay (the link opened in a new tab), the address catches up after that.
   */
  const leave = useCallback(() => {
    left.current = true;
    window.setTimeout(() => {
      left.current = false;
      setTick((n) => n + 1);
    }, LEAVE_WAIT_MS);
  }, []);
  return { replaceNext, leave };
}
