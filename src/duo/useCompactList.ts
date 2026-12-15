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
 * The height the inline area needs: heading + status line + two rows (measured when they are on
 * the page, else in rem: the rows are 3.5rem + 2 × 6 px, the heading and status ~1.5rem each).
 */
function neededPx(area: HTMLElement): number {
  const rem = remPx();
  const heading = area.querySelector<HTMLElement>('.duo-public-heading');
  const status = area.querySelector<HTMLElement>('.duo-public-status');
  const row = area.querySelector<HTMLElement>('.duo-public-row');
  const rowPx = row ? row.offsetHeight : 3.5 * rem + 4;
  const headingPx = heading ? heading.offsetHeight : 1.5 * rem;
  const statusPx = status ? status.offsetHeight : 1.5 * rem;
  // Gaps: heading → list, between rows, list → status (CSS: 6 px each).
  return Math.ceil(headingPx + statusPx + 2 * rowPx + 3 * 6);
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
  const need = useRef<number | null>(null);
  const measure = useCallback(() => {
    const area = areaRef.current;
    if (!area) return;
    let next: boolean;
    if (window.matchMedia?.(SHORT_LANDSCAPE).matches) next = true;
    else {
      const room = roomFor(area);
      // The inline area's own numbers when it is on the page; the last known (or rem) else.
      if (!compactRef.current || need.current === null) need.current = neededPx(area);
      const required = need.current + (compactRef.current ? COMPACT_HYSTERESIS_PX : 0);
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
