// SCRUM-377 (SCRUM-381): browser Back with a window open closes only that window (Settings, the
// hint, the leaderboard, Pexeso help, the leave question, the level-age popup, the profile
// windows, the dress-up view...). Every window registers its own close here while it is open
// (the same close as its X or Escape, so focus returns where that close returns it); browser
// Back/Forward closes the newest one and keeps the screen.
import { useEffect, useRef } from 'react';

const open: { close: () => void }[] = [];

/** Closes the newest open window; false when no window is open. */
export function closeTopWindow(): boolean {
  const top = open.at(-1);
  if (!top) return false;
  top.close();
  return true;
}

/** Whether any window is open (for tests). */
export const windowOpen = () => open.length > 0;

/** While mounted (and `close` is not null), browser Back calls `close` instead of moving on. */
export function useBackClose(close: (() => void) | null) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  const on = close !== null;
  useEffect(() => {
    if (!on) return;
    const entry = { close: () => latest.current?.() };
    open.push(entry);
    return () => {
      const at = open.indexOf(entry);
      if (at !== -1) open.splice(at, 1);
    };
  }, [on]);
}
