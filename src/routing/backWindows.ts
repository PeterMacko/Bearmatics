// SCRUM-377: browser Back with a window open closes only that window (Settings, the hint, the
// leaderboard, Pexeso help, the leave question, the level-age popup, the profile windows, the
// dress-up view...). Every window registers its own close here while it is open (the same close
// as its X or Escape, so focus returns where that close returns it).
//
// Code review fix (the usual modal pattern): a window opened by a tap adds ONE entry of its own
// (same address, `window` in its state), so browser Back has an entry to leave even on the first
// entry of a visit (a fresh tab or a link), where a Back would otherwise leave the app. Back from
// that entry closes the window; the window's own close (X, Escape, a tap outside, Start...) goes
// back over its entry, so Forward never opens it again. A window opened without a tap (by a
// browser Back: the leave question) gets no entry: Back then closes it and the app undoes the
// move (useScreenHistory).
//
// QA383-01 (approved): the leave question is the one window Back does not close. Back or
// Forward while it is up is undone (history.go) and the question stays, focus unchanged; only
// its own buttons and Escape answer it.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { entryOf, isLeaving, moving, setCurrentEntry, walk } from './ownMoves';

type OpenWindow = {
  close: () => void;
  entry: number | null;
  closing: boolean;
  /** Back and Forward leave it open (the leave question). */
  stays: boolean;
};
const open: OpenWindow[] = [];
let nextEntry = 1;
// The app's history is live (useScreenHistory wrote its first entry); before that, and in tests
// of a single component, windows add no entries.
let live = false;
// A window opened now was not opened by a tap (a browser Back is being answered).
let quiet = false;

/** useScreenHistory: windows may add their own entries (or not, when the app is gone). */
export function setWindowEntries(on: boolean) {
  live = on;
  if (on) return;
  quiet = false;
  open.length = 0;
}
/** The window that opens next comes from a browser Back/Forward: no entry of its own. */
export function quietWindows() {
  quiet = true;
}
/** A tap or a key: windows opened from now on are the user's again. */
export function userInput() {
  quiet = false;
}

function mayAddEntry(): boolean {
  if (!live || quiet || moving() || isLeaving()) return false;
  // Chrome lets Back skip an entry added without a user tap; such a window gets no entry.
  const activation = (navigator as { userActivation?: { isActive: boolean } }).userActivation;
  if (activation && !activation.isActive) return false;
  return entryOf(window.history.state) !== null;
}

function addEntry(): number {
  const here = entryOf(window.history.state)!;
  const id = nextEntry++;
  const entry = { ...here, prevKey: here.key, depth: here.depth + 1, window: id };
  window.history.pushState(entry, '', window.location.href);
  setCurrentEntry(entry);
  return id;
}

/** The newest open window stays up on Back and Forward (the leave question). */
export const topWindowStays = () => open.at(-1)?.stays === true;

/** Closes the newest open window; false when no window is open. */
export function closeTopWindow(): boolean {
  const top = open.at(-1);
  if (!top) return false;
  top.entry = null; // the browser has left its entry already, or it has none
  top.close();
  return true;
}

/** Back left window entry `id`: closes the window it belongs to (false when none is open). */
export function closeWindowOf(id: number): boolean {
  const owner = open.find((w) => w.entry === id);
  if (!owner) return false;
  owner.entry = null;
  owner.close();
  return true;
}

/** Whether an open window owns the window entry `id`. */
export const ownsEntry = (id: number) => open.some((w) => w.entry === id);

/**
 * While mounted (and `close` is not null), browser Back calls `close` instead of moving on.
 * `stays`: Back and Forward are undone and the window stays open (the leave question).
 */
export function useBackClose(close: (() => void) | null, { stays = false } = {}) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  const on = close !== null;
  const mine = useRef<OpenWindow | null>(null);
  // A layout effect: the entry is added in the commit of the tap that opened the window.
  useLayoutEffect(() => {
    if (!on) return;
    // StrictMode's second run keeps the entry of the first.
    const reuse = mine.current?.closing ? mine.current : null;
    const win: OpenWindow = reuse ?? {
      close: () => latest.current?.(),
      entry: mayAddEntry() ? addEntry() : null,
      closing: false,
      stays,
    };
    win.closing = false;
    win.stays = stays;
    mine.current = win;
    open.push(win);
    return () => {
      const at = open.indexOf(win);
      if (at !== -1) open.splice(at, 1);
      win.closing = true;
      queueMicrotask(() => {
        if (!win.closing) return; // opened again at once (StrictMode)
        mine.current = null;
        // Closed by its own button: go back over its entry (a screen change from inside the
        // window steps over it in useScreenHistory instead).
        if (!live || win.entry === null || moving() || isLeaving()) return;
        if (entryOf(window.history.state)?.window === win.entry) walk(-1);
      });
    };
  }, [on, stays]);
}
