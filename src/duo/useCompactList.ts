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

/** Space kept between the app bar and the hub's title (rv-app #3 follow-up). */
export const BAR_GAP_PX = 4;

/**
 * How far (px) the hub's title (h2) sits under the app bar, including the gap; 0 when clear or
 * when they do not share columns (the bar is a side column on short landscape phones).
 */
function underBar(area: HTMLElement): number {
  const bar = document.querySelector('.app-bar')?.getBoundingClientRect();
  const head = area.closest('.duo-hub')?.querySelector('.menu-heading h2')?.getBoundingClientRect();
  if (!bar || !head || head.right <= bar.left || head.left >= bar.right) return 0;
  if (bar.bottom <= bar.top) return 0;
  return Math.max(0, bar.bottom + BAR_GAP_PX - head.top);
}

/**
 * How tall the area may be without the page scrolling (forced layouts, nothing painted).
 * rv-app #3: the inline area is always this tall, so it must also keep the hub's heading clear
 * of the app bar: on vertically centred hubs (tablets, desktops) a taller area grows upwards
 * too, and the room by page scroll alone put the heading under the floating bar.
 */
export function roomFor(area: HTMLElement): number {
  const root = document.documentElement;
  const { height, minHeight, maxHeight, overflow } = area.style;
  const room = area.style.getPropertyValue('--duo-public-room');
  const tall = (px: number) => {
    area.style.height = `${px}px`;
    area.style.minHeight = `${px}px`;
  };
  area.style.setProperty('--duo-public-room', 'none');
  area.style.maxHeight = 'none';
  area.style.overflow = 'hidden';
  // Under the bar already with no room at all: not this area's doing (never held against it).
  tall(0);
  const before = underBar(area);
  tall(PROBE_PX);
  let fits = PROBE_PX - (root.scrollHeight - root.clientHeight);
  tall(fits);
  if (fits > 0 && underBar(area) > before) {
    // The tallest area that keeps the heading where it was clear: the heading only moves up as
    // the area grows, so halve the step until it is within a pixel.
    let low = 0;
    let high = fits;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      tall(mid);
      if (underBar(area) > before) high = mid;
      else low = mid;
    }
    fits = low;
  }
  Object.assign(area.style, { height, minHeight, maxHeight, overflow });
  if (room) area.style.setProperty('--duo-public-room', room);
  else area.style.removeProperty('--duo-public-room');
  return fits;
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
    // The page's size (window, rotation, text size, bar height) and the hub's content: every
    // part of the hub, also its heading outside the panel, by border box (QA L1: in Firefox,
    // signed in, the app bar's points arrived after the first measure and AppBar moved the
    // heading down below the bar with padding (--bar-drop); nothing measured again, so the
    // stale room stayed until the first games re-rendered the list and the hub re-centred by
    // 8 px), and the app bar the heading must stay clear of.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
    const watch = (el: Element | null | undefined) =>
      el && observer?.observe(el, { box: 'border-box' });
    watch(document.documentElement);
    watch(document.body);
    const hub = areaRef.current?.closest('.duo-hub');
    for (const part of hub ? [...hub.children] : []) watch(part);
    watch(areaRef.current?.closest('.pick-panel'));
    watch(document.querySelector('.app-bar'));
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
