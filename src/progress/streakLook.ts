import { fill, pointsText, type Copy } from '../i18n';
import type { Streak } from './api';
import type { HoneyLook } from './honey/art';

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
