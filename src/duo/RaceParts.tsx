// SCRUM-448: the parts of the race screen, driven by props (useDuoState gives them the room):
// the 3-2-1 countdown over the board area, the running clock with the limit, and the race bear
// row (helper 3 reuses it on the recap).
import { useEffect, useState } from 'react';
import { fill, type Copy } from '../i18n';
import { prefersReducedMotion } from '../motion';
import SeatBear from './SeatBear';
import { clockText, countdownAt, raceElapsed, serverNow, type RaceSeat } from './raceTime';

/** The server clock (Date.now() + offset), re-read every `every` ms while `active`. */
export function useServerNow(offset: number, active = true, every = 200) {
  const [now, setNow] = useState(() => serverNow(offset));
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(serverNow(offset)), every);
    return () => window.clearInterval(timer);
  }, [offset, active, every]);
  return now;
}

/** The countdown's text at a moment: "3", "2", "1", "Go!" or nothing. */
export const countdownText = (t: Copy, value: ReturnType<typeof countdownAt>) =>
  value === null ? '' : value === 'go' ? t.duo.race.go : String(value);

/**
 * The 3-2-1 countdown, driven by the server's `goAt` (every device switches at the same server
 * moment, within the clock offset's error). Covers the board area; said politely (3, 2, 1; the
 * race screen says the go). Reduced motion: no scale animation. Renders nothing once "Go!" has
 * been shown.
 */
export function RaceCountdown({
  t,
  goAt,
  offset,
}: {
  t: Copy;
  goAt: number;
  /** Server clock minus this device's clock, ms. */
  offset: number;
}) {
  const now = useServerNow(offset, true, 100);
  const [reduced] = useState(prefersReducedMotion);
  const value = countdownAt(goAt, now);
  const text = countdownText(t, value);
  return (
    <div
      className="race-countdown"
      data-value={value ?? undefined}
      data-reduced={reduced || undefined}
      hidden={value === null}
    >
      <span className="sr-only">{t.duo.race.countdownLabel}</span>
      <span key={text} className="race-countdown-value" aria-hidden="true">
        {text}
      </span>
      {/* SCRUM-449 (rv-app #4): says 3, 2, 1 only; "Go! Draw the trail." comes once from the
          race screen's polite line (the visible "Go!" stays). */}
      <p className="sr-only race-countdown-said" role="status" aria-live="polite">
        <span key={text}>{value === 'go' ? '' : text}</span>
      </p>
    </div>
  );
}

/** "Time 1:23 of 3:00" (the clock's name, read on demand). */
export const clockName = (t: Copy, ms: number, limitMs: number) =>
  fill(t.duo.race.clockName, { time: clockText(ms), limit: clockText(limitMs) });

/**
 * The race clock: "1:23 / 3:00", running from the server's go (or stopped at my time). It is a
 * `timer` that is never live (not announced every second); its button says the time on demand
 * (`onSay`: the screen's polite line).
 */
export function RaceClock({
  t,
  goAt,
  offset,
  limitMs,
  stoppedMs = null,
  onSay,
}: {
  t: Copy;
  goAt: number;
  offset: number;
  limitMs: number;
  /** My finished time (the clock stands still on it). */
  stoppedMs?: number | null;
  onSay: (text: string) => void;
}) {
  const now = useServerNow(offset, stoppedMs === null);
  const ms = stoppedMs ?? raceElapsed(goAt, now, limitMs);
  const name = clockName(t, ms, limitMs);
  return (
    <div className="race-clock" role="timer" aria-live="off" data-ms={Math.floor(ms / 1000)}>
      <button
        type="button"
        className="race-clock-button"
        aria-label={name}
        onClick={() => onSay(name)}
      >
        <span className="race-clock-time">{clockText(ms)}</span>
        <span className="race-clock-limit"> / {clockText(limitMs)}</span>
      </button>
    </div>
  );
}

/** A seat's race line under its bear: "solving…", "✓ 1:23", "didn't finish" (left: SeatBear). */
export function raceNote(t: Copy, s: RaceSeat): string {
  const r = t.duo.race;
  if (s.presence === 'left' || !s.race) return '';
  if (s.race.state === 'finished') return `✓ ${clockText(s.race.ms ?? 0)}`;
  if (s.race.state === 'dnf') return r.dnf;
  return r.solving;
}

/** The same in words for the frame's name: "solving", "finished, 1:23", "didn't finish". */
export function raceSpoken(t: Copy, s: RaceSeat): string | undefined {
  const r = t.duo.race;
  if (s.presence === 'left' || !s.race) return undefined;
  if (s.race.state === 'finished')
    return fill(r.finishedSpoken, { time: clockText(s.race.ms ?? 0) });
  if (s.race.state === 'dnf') return r.dnf;
  return r.solvingSpoken;
}

/**
 * SCRUM-448: the race bear row in seat order: each player's bear in its seat frame (mine with
 * "You"), its race state under it (solving…, ✓ + time, didn't finish; left and away ⏳ come from
 * SeatBear). No turn glow: a race has no turns. Reusable on the recap (helper 3).
 */
export function RaceBearRow({
  t,
  seats,
  you,
  size = 40,
}: {
  t: Copy;
  seats: readonly RaceSeat[];
  you: number;
  size?: number;
}) {
  return (
    <ul className="duo-bears race-bears" aria-label={t.duo.places}>
      {seats.map((s) => {
        const note = raceNote(t, s);
        return (
          <li
            key={s.seat}
            className="duo-bear race-bear"
            data-seat={s.seat}
            data-race={s.presence === 'left' ? 'left' : (s.race?.state ?? undefined)}
            data-ms={s.race?.ms ?? undefined}
          >
            <SeatBear
              t={t}
              seat={s.seat}
              look={s.look}
              mine={s.seat === you}
              size={size}
              presence={s.presence}
              extra={raceSpoken(t, s)}
            />
            {note && (
              <span className="race-bear-state" aria-hidden="true">
                {note}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
