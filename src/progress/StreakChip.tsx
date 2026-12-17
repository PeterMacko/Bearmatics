import { fill, pointsText, type Copy } from '../i18n';
import type { Streak } from './api';
import type { HoneyLook } from './honey/art';
import HoneyIcon from './honey/HoneyIcon';

/**
 * Look and accessible name of a streak (bar and summary). SCRUM-466: the honey picture is
 * faded until today's lesson counted (also with no streak yet) and crystallized when frozen.
 */
export function streakLook(t: Copy['points'], streak: Streak): { look: HoneyLook; label: string } {
  const days = pointsText(t.dayUnits, streak.streak);
  if (streak.frozen) return { look: 'frozen', label: fill(t.streakFrozen, { days }) };
  if (streak.streak < 1) return { look: 'faded', label: t.noStreak };
  if (!streak.today) return { look: 'faded', label: fill(t.streakWaiting, { days }) };
  return { look: 'normal', label: fill(t.streak, { days }) };
}

/**
 * Streak next to the badge in the app bar (SCRUM-118, SCRUM-466): the still honey picture of
 * the streak's tier (nothing moves in the bar) and the day number; frozen: on wider screens
 * with "Finish one lesson to warm up your streak", on phones the frozen jar only.
 */
export default function StreakChip({ t, streak }: { t: Copy['points']; streak: Streak }) {
  const { look, label } = streakLook(t, streak);
  return (
    <span className={`streak-chip ${look}`} role="img" aria-label={label} title={label}>
      <HoneyIcon days={streak.streak} look={look} />
      {streak.streak >= 1 && (
        <span className="streak-days" aria-hidden="true">
          {streak.streak}
        </span>
      )}
      {streak.frozen && (
        <span className="streak-warm-up" aria-hidden="true">
          {t.warmUp}
        </span>
      )}
    </span>
  );
}
