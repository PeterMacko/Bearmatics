// SCRUM-449: the race recap's ranking (pure). Finishers by whole seconds (as the clock shows
// them, m:ss), equal whole seconds share a place (1, 1, 3: standard competition ranking); then
// the players who did not finish (no place), then the players who left (no place, no time).
// The seat number orders rows inside each group (display only: it never changes a place).
import type { TrailTime } from '../../shared/roomsProtocol';

export type RaceRankRow = Readonly<{
  seat: TrailTime['seat'];
  state: TrailTime['state'];
  /** The server's time (finished only; null otherwise). */
  ms: number | null;
  /** 1-4 for finishers; null for "didn't finish" and "left". */
  place: number | null;
  /** The fastest whole seconds (place 1, ties included). */
  fastest: boolean;
}>;

/** Whole seconds of a race time (what m:ss shows and what places compare). */
export const wholeSeconds = (ms: number) => Math.max(0, Math.floor(ms / 1000));

const GROUP: Record<TrailTime['state'], number> = { finished: 0, dnf: 1, left: 2 };

/** The ranked rows of a round's `result.times` (any order in; finishers, dnf, left out). */
export function rankRace(times: readonly TrailTime[]): RaceRankRow[] {
  const secs = (t: TrailTime) => (t.state === 'finished' ? wholeSeconds(t.ms ?? 0) : 0);
  const finishers = times.filter((t) => t.state === 'finished');
  const best = finishers.length ? Math.min(...finishers.map(secs)) : null;
  return [...times]
    .sort(
      (a, b) =>
        GROUP[a.state] - GROUP[b.state] ||
        (a.state === 'finished' ? secs(a) - secs(b) : 0) ||
        a.seat - b.seat,
    )
    .map((t) => {
      const finished = t.state === 'finished';
      return {
        seat: t.seat,
        state: t.state,
        ms: finished ? (t.ms ?? 0) : null,
        place: finished ? 1 + finishers.filter((f) => secs(f) < secs(t)).length : null,
        fastest: finished && secs(t) === best,
      };
    });
}

/**
 * SCRUM-449 (AC10): the points of a finished round for the seat `you`: the fastest whole
 * seconds (ties too) 2; everyone else still in the room at the end (finished or didn't finish)
 * 1; nobody finished: everyone present 1; left (or not in the result): 0 (nothing is saved).
 */
export function racePoints(times: readonly TrailTime[], you: number): 0 | 1 | 2 {
  const mine = times.find((t) => t.seat === you);
  if (!mine || mine.state === 'left') return 0;
  const row = rankRace(times).find((r) => r.seat === you);
  return row?.fastest ? 2 : 1;
}
