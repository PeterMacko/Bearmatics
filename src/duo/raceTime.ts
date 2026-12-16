// SCRUM-448: Trail race with friends: the race's clock maths (pure; the screens tick them).
// Every time comes from the server: `goAt` is the server's epoch ms of "go", and `offset` is
// how far the server clock is ahead of this device's (server now = Date.now() + offset), so
// every device counts from the same moment whatever its own clock says.
import type { SeatView } from '../../shared/roomsProtocol';
import type { TrailLevel } from '../logic/numberTrail';

/** Placeholder until the rooms protocol v6 lands (helper 1): the same values. */
export const RACE_COUNTDOWN_MS = 3000;
export const RACE_LIMIT_MS: Readonly<Record<TrailLevel, number>> = {
  9: 180_000,
  10: 180_000,
  11: 360_000,
  12: 360_000,
};
/** "Go!" stays over the board this long after go. */
export const RACE_GO_SHOWN_MS = 1000;
/** The one "1 minute left" warning. */
export const RACE_WARN_LEFT_MS = 60_000;

export type RaceState = 'solving' | 'finished' | 'dnf';
/** A seat in a race: the v5 seat plus its race state (null outside a round). */
export type RaceSeat = Pick<SeatView, 'seat' | 'look' | 'presence' | 'ready'> & {
  race: null | Readonly<{ state: RaceState; ms: number | null }>;
};

/** "1:23" (whole seconds, rounded down; never negative). */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The server's clock now, seen from this device. */
export const serverNow = (offset: number, local = Date.now()) => local + offset;

/**
 * What the countdown shows at server time `now`: 3, 2, 1 in the 3 s before go, 'go' for a
 * moment after it, then null (the board alone).
 */
export function countdownAt(goAt: number, now: number): 3 | 2 | 1 | 'go' | null {
  const left = goAt - now;
  if (left > 2000) return 3;
  if (left > 1000) return 2;
  if (left > 0) return 1;
  return -left < RACE_GO_SHOWN_MS ? 'go' : null;
}

/** The race time at server time `now`: from go, never below 0 or above the limit. */
export const raceElapsed = (goAt: number, now: number, limitMs: number) =>
  Math.min(limitMs, Math.max(0, now - goAt));

/**
 * The server clock offset from a ping's round trip: the server's time was read about half way
 * through it.
 */
export const offsetFromPong = (sentLocal: number, rttMs: number, serverAt: number) =>
  serverAt + rttMs / 2 - (sentLocal + rttMs);
