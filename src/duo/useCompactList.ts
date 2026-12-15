// SCRUM-430: inline public games list or the compact button. Inline when the list area can be at
// least as tall as its heading, the status line and two rows without the page scrolling;
// otherwise compact. Measured on the real page: the area is made very tall for one synchronous
// layout read and the page's overflow says how tall it may be (works for every hub layout,
// also the vertically centred ones). Short landscape phones are always compact. Measured again
// on resize, rotation, text-size and content changes; a small hysteresis keeps it from
// flip-flopping. The room is also handed to CSS (`--duo-public-room`) so the inline list scrolls
// inside instead of the page.
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** The short landscape rule of the app (phone landscape): always compact. */
export const SHORT_LANDSCAPE = '(max-height: 500px) and (orientation: landscape)';
/** Grow back to inline only with this much room to spare (no flip-flop at the edge). */
export const COMPACT_HYSTERESIS_PX = 8;
const PROBE_PX = 10000;

const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/**
 * The height the inline area needs: heading + status line + two rows + gaps, from the text size
 * (the same number with 0, 2 or 12 games, so the mode never depends on how many games wait).
 * Rows: 48 px or the tiles (0.95rem digit + 1.5rem picture) + padding and border.
 */
export function neededPx(): number {
  const rem = remPx();
  const row = Math.max(49, 2.45 * rem + 10);
  return Math.ceil(1.3 * rem + 1.55 * rem + 2 * row + 3 * 6 + 4);
}

/** How tall the area may be without the page scrolling (one forced layout). */
export function roomFor(area: HTMLElement): number {
  const root = document.documentElement;
  const { height, minHeight, maxHeight, overflow } = area.style;
  const room = area.style.getPropertyValue('--duo-public-room');
  area.style.setProperty('--duo-public-room', 'none');
  area.style.height = `${PROBE_PX}px`;
  area.style.minHeight = `${PROBE_PX}px`;
  area.style.maxHeight = 'none';
  area.style.overflow = 'hidden';
  const excess = root.scrollHeight - root.clientHeight;
  Object.assign(area.style, { height, minHeight, maxHeight, overflow });
  if (room) area.style.setProperty('--duo-public-room', room);
  else area.style.removeProperty('--duo-public-room');
  return PROBE_PX - excess;
}

export function useCompactList(areaRef: RefObject<HTMLElement | null>): boolean {
  const [compact, setCompact] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.(SHORT_LANDSCAPE).matches,
  );
  const compactRef = useRef(compact);
  const measure = useCallback(() => {
    const area = areaRef.current;
    if (!area) return;
    let next: boolean;
    if (window.matchMedia?.(SHORT_LANDSCAPE).matches) next = true;
    else {
      const room = roomFor(area);
      const required = neededPx() + (compactRef.current ? COMPACT_HYSTERESIS_PX : 0);
      next = room < required;
      if (!next) area.style.setProperty('--duo-public-room', `${Math.floor(room)}px`);
    }
    if (next) area.style.removeProperty('--duo-public-room');
    if (next !== compactRef.current) {
      compactRef.current = next;
      setCompact(next);
    }
  }, [areaRef]);
  useLayoutEffect(() => {
    measure();
  });
  useLayoutEffect(() => {
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    // The page's size (window, rotation, text size, bar height) and the hub's content.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
    observer?.observe(document.documentElement);
    if (document.body) observer?.observe(document.body);
    const hub = areaRef.current?.closest('.pick-panel');
    if (hub) observer?.observe(hub);
    window.addEventListener('resize', later);
    window.addEventListener('orientationchange', later);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', later);
      window.removeEventListener('orientationchange', later);
    };
  }, [areaRef, measure]);
  return compact;
}
