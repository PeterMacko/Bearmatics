// SCRUM-461 honey streak: which picture a streak of N days shows (the tier table in the
// feature's scope). One function for the top bar, summary, leaderboard, window and full screens.

/** How full one jar is; 'dotted' = the dotted outline of an empty jar (no streak yet). */
export type Fill = 'dotted' | 'empty' | 'little' | 'half' | 'full';

/** The picture for a streak: one or three jars (front + two half-hidden back jars) or the hive. */
export type HoneyTier =
  { kind: 'jars'; front: Fill; backLeft: Fill | null; backRight: Fill | null } | { kind: 'hive' };

/** The days on which the picture changes (milestones), in order. */
export const TIER_DAYS = [6, 14, 30, 40, 60, 80, 120] as const;

const one = (front: Fill): HoneyTier => ({ kind: 'jars', front, backLeft: null, backRight: null });
const three = (front: Fill, backLeft: Fill, backRight: Fill): HoneyTier => ({
  kind: 'jars',
  front,
  backLeft,
  backRight,
});

/** The tier picture for a streak of `days` (0 or less = no streak). */
export function honeyTier(days: number): HoneyTier {
  if (days >= 120) return { kind: 'hive' };
  if (days >= 80) return three('full', 'full', 'full');
  if (days >= 60) return three('half', 'full', 'full');
  if (days >= 40) return three('empty', 'full', 'full');
  if (days >= 30) return three('half', 'full', 'empty');
  if (days >= 14) return one('full');
  if (days >= 6) return one('half');
  if (days >= 1) return one('little');
  return one('dotted');
}

/** The next day on which the picture changes, or null at the hive (120+). */
export function nextTierDay(days: number): number | null {
  return TIER_DAYS.find((day) => day > days) ?? null;
}

/** Is `days` a milestone day (the picture changes on it)? */
export const isMilestone = (days: number) => (TIER_DAYS as readonly number[]).includes(days);
