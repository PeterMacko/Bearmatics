// SCRUM-377 (code review fix): the app's own moves in the browser history, shared by the screen
// history (useScreenHistory) and the windows (backWindows).
//
// - Every entry the app writes carries a ScreenEntry in `history.state`. `depth` counts the app
//   entries below it, so it also says where an entry is: a popstate that lands on the depth our
//   own history.back()/go() aims at is that move (keyed on the target, never on time), any other
//   one is the user's.
// - An own move that has not landed after BACK_WAIT_MS lets the writes go on, but it is never
//   repeated: the late popstate is still known as ours when it comes (no double step).
// - `leaving`: the page is leaving for another page (the About link); a history write or move now
//   would cancel that navigation in Chromium.

/** What the app keeps in `history.state` for each of its entries. */
export type ScreenEntry = Readonly<{
  bearmatics: 1;
  key: string;
  prevKey: string | null;
  depth: number;
  /** A window's own entry (same screen, same address): Back from it closes that window. */
  window?: number;
}>;

/** After this long without the landing of our own move, the writes go on (the move is not redone). */
export const BACK_WAIT_MS = 1000;

/** The app's entry in a history state, or null for an entry the app did not write. */
export function entryOf(state: unknown): ScreenEntry | null {
  const s = state as Partial<ScreenEntry> | null;
  if (s?.bearmatics !== 1 || typeof s.key !== 'string') return null;
  return {
    bearmatics: 1,
    key: s.key,
    prevKey: s.prevKey ?? null,
    depth: s.depth ?? 0,
    ...(typeof s.window === 'number' ? { window: s.window } : {}),
  };
}

// The entry the app is on (written, added by a window or landed on): where a browser move came
// from (its state is gone once the popstate arrives).
let current: ScreenEntry | null = null;
export const currentEntry = () => current;
export function setCurrentEntry(entry: ScreenEntry | null) {
  current = entry;
}

let move: { depth: number; late: boolean; timer: number } | null = null;
let onLate: (() => void) | null = null;
let leaving = false;
let onBackHere: (() => void) | null = null;

/** Our own move is on its way: history writes wait for its popstate. */
export const moving = () => move !== null && !move.late;

/** history.go(delta) as the app's own move (its popstate is not a user's Back or Forward). */
export function walk(delta: number) {
  if (move) window.clearTimeout(move.timer);
  const depth = (entryOf(window.history.state)?.depth ?? 0) + delta;
  const timer = window.setTimeout(() => {
    if (move?.timer !== timer) return;
    move.late = true;
    onLate?.();
  }, BACK_WAIT_MS);
  move = { depth, late: false, timer };
  window.history.go(delta);
}

/** A popstate arrived: true when it is the landing of our own move (the move is done). */
export function ownLanding(state: unknown): boolean {
  if (!move) return false;
  const own = (entryOf(state)?.depth ?? 0) === move.depth;
  window.clearTimeout(move.timer);
  move = null;
  return own;
}

/** Call just before the page is left for another page (the About link). */
export function leavePage() {
  leaving = true;
}
export const isLeaving = () => leaving;
/** The page is still here (a popstate, a tap, a key, pageshow): history writes go on. */
export function stillHere() {
  if (!leaving) return;
  leaving = false;
  onBackHere?.();
}

/** A new app on this page (tests mount one app after another): nothing carried over. */
export function resetMoves(handlers: { onLate: () => void; onBackHere: () => void } | null) {
  if (move) window.clearTimeout(move.timer);
  move = null;
  leaving = false;
  current = null;
  onLate = handlers?.onLate ?? null;
  onBackHere = handlers?.onBackHere ?? null;
}
