import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { BAR_GAP_PX, roomFor, useCompactList } from './useCompactList';

// rv-app #3 follow-up: the inline area is always as tall as its room, so the room must keep the
// hub's title clear of the floating app bar on vertically centred hubs (tablets, desktops),
// not only keep the page from scrolling. jsdom has no layout: a tiny centred-page model.

const VIEW = 800;
const TOP = 16; // the hub's container starts here (under the bar, which floats over it)
const OTHER = 300; // the rest of the hub
const BAR = { top: 6, bottom: 54, left: 8, right: 1000 };

function page({ centred }: { centred: boolean }) {
  document.body.innerHTML =
    '<nav class="app-bar"></nav><section class="duo-hub"><div class="menu-heading"><h2>Play</h2></div><div class="pick-panel"><div class="duo-public"></div></div></section>';
  const area = document.querySelector<HTMLElement>('.duo-public')!;
  const h = () => parseFloat(area.style.height) || 0;
  const content = () => OTHER + h();
  const titleTop = () => TOP + (centred ? Math.max(0, (VIEW - TOP - content()) / 2) : 0);
  const rect = (r: { top: number; bottom: number; left: number; right: number }) =>
    ({ ...r, x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top }) as DOMRect;
  document.querySelector('.app-bar')!.getBoundingClientRect = () => rect(BAR);
  document.querySelector('h2')!.getBoundingClientRect = () =>
    rect({ top: titleTop(), bottom: titleTop() + 30, left: 100, right: 500 });
  const root = document.documentElement;
  Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => VIEW });
  Object.defineProperty(root, 'scrollHeight', {
    configurable: true,
    get: () => Math.max(VIEW, TOP + content()),
  });
  return { area, titleTop, h };
}

afterEach(() => {
  delete (document.documentElement as { scrollHeight?: number }).scrollHeight;
  delete (document.documentElement as { clientHeight?: number }).clientHeight;
  document.body.innerHTML = '';
});

describe('roomFor', () => {
  test('a top-aligned hub: the room is what fits without page scroll', () => {
    const { area } = page({ centred: false });
    expect(roomFor(area)).toBe(VIEW - TOP - OTHER);
  });

  test('a centred hub: the room keeps the title below the app bar (not just no page scroll)', () => {
    const { area, titleTop } = page({ centred: true });
    const room = roomFor(area);
    // Without the bar the page would allow 484 px; the title then sat at 16 px, under the bar.
    expect(room).toBeLessThan(VIEW - TOP - OTHER);
    area.style.height = `${room}px`;
    expect(titleTop()).toBeGreaterThanOrEqual(BAR.bottom + BAR_GAP_PX);
    area.style.height = `${room + 2}px`;
    expect(titleTop()).toBeLessThan(BAR.bottom + BAR_GAP_PX);
  });

  test('the area keeps its own styles after measuring', () => {
    const { area } = page({ centred: true });
    area.style.setProperty('--duo-public-room', '123px');
    area.style.maxHeight = '50px';
    roomFor(area);
    expect(area.style.height).toBe('');
    expect(area.style.minHeight).toBe('');
    expect(area.style.maxHeight).toBe('50px');
    expect(area.style.getPropertyValue('--duo-public-room')).toBe('123px');
  });
});

describe('useCompactList', () => {
  test('QA L1: measures again when the heading (outside the panel), the panel or the app bar change, by border box', () => {
    const observed: [Element, ResizeObserverOptions | undefined][] = [];
    const Real = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      observe(el: Element, o?: ResizeObserverOptions) {
        observed.push([el, o]);
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      document.body.innerHTML =
        '<nav class="app-bar"></nav><section class="duo-hub"><div class="menu-heading"><h2>Play</h2></div><div class="pick-panel" id="host"></div></section>';
      function Area() {
        const ref = useRef<HTMLDivElement>(null);
        useCompactList(ref);
        return <div ref={ref} className="duo-public" />;
      }
      const { unmount } = render(<Area />, { container: document.getElementById('host')! });
      const names = observed.map(([el]) => el.className || el.tagName);
      for (const name of ['menu-heading', 'pick-panel', 'app-bar']) expect(names).toContain(name);
      // Padding (AppBar's --bar-drop on the heading) changes the border box, not the content box.
      for (const [, o] of observed) expect(o?.box).toBe('border-box');
      unmount();
    } finally {
      globalThis.ResizeObserver = Real;
    }
  });
});
