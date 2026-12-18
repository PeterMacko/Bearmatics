import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { fill, pointsText, type Copy } from '../i18n';
import { watchResize } from '../watchResize';
import type { Streak } from './api';
import HoneyScene from './honey/HoneyScene';
import { nextTierDay } from './honey/tier';
import { streakLook } from './streakLook';

/**
 * The streak window's text (SCRUM-466, decision 6): the days in a row and the way to the next
 * picture; not yet today adds how to keep it; frozen says how to warm it up; no streak one line.
 */
export function streakLines(t: Copy['points'], streak: Streak): string[] {
  const days = streak.streak;
  if (days < 1) return [t.windowNone];
  const inRow = fill(t.inRow, { days: pointsText(t.dayUnits, days) });
  if (streak.frozen) return [inRow, t.windowFrozen];
  const next = nextTierDay(days);
  const more = next === null ? '' : pointsText(t.moreDayUnits, next - days);
  const way =
    next === null ? t.hiveFull : fill(next === 120 ? t.toHive : t.toNextJar, { days: more });
  return streak.today ? [inRow, way] : [inRow, way, t.windowWaiting];
}

/** The window's picture: this tall when there is room, never smaller than the minimum (px). */
export const SCENE_SIZE = { max: 150, min: 56 } as const;

/**
 * The streak window's content: the animated honey picture of the current tier (still with
 * reduced motion), the text and `children` (the preview's test form). The picture shrinks by
 * what the window's content overflows (short landscape phones, 200% text), so the text stays
 * in view; below the minimum the window's content scrolls.
 */
export default function StreakWindow({
  t,
  streak,
  children,
}: {
  t: Copy['points'];
  streak: Streak;
  children?: ReactNode;
}) {
  const { look } = streakLook(t, streak);
  const lines = streakLines(t, streak);
  const ref = useRef<HTMLDivElement>(null);
  const key = lines.join('|');
  useLayoutEffect(() => {
    const body = ref.current;
    const scene = body?.querySelector<SVGSVGElement>('.honey-scene');
    const content = body?.closest('.hint-dialog-content');
    if (!body || !scene || !content) return;
    const fit = () => {
      scene.style.height = `${SCENE_SIZE.max}px`;
      const over = content.scrollHeight - content.clientHeight;
      const size = Math.max(SCENE_SIZE.min, Math.min(SCENE_SIZE.max, SCENE_SIZE.max - over));
      scene.style.height = `${size}px`;
    };
    fit();
    return watchResize(fit, [body], { frame: 'next', fonts: true, visualViewport: true });
  }, [key, children]);
  return (
    <div className="streak-window" ref={ref}>
      <HoneyScene days={streak.streak} look={look} size={SCENE_SIZE.max} />
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {children}
    </div>
  );
}
