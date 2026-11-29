import { afterEach, describe, expect, test, vi } from 'vitest';
import { fakeLayout } from '../testing/fakeLayout';
import { inCompactLesson, PAGE_MARGIN, pageOverflow, shrinkToFit } from './fitToPage';

// SCRUM-335 RF-03: the measure and the shrink loop the fit hooks share.

let stop = () => {};
afterEach(() => stop());

const part = (bottom: number) => {
  const el = document.createElement('div');
  el.dataset.bottom = String(bottom);
  return el;
};
const layout = (height: number, scrollHeight?: number) => {
  const fake = fakeLayout({
    viewport: { width: 800, height },
    scrollHeight: scrollHeight === undefined ? undefined : () => scrollHeight,
    rect: (el) => ({ bottom: Number((el as HTMLElement).dataset.bottom) || 0 }),
  });
  stop = fake.stop;
};

describe('pageOverflow', () => {
  test('the lowest part + 8 px past the viewport, or the scroll height, or 0', () => {
    layout(500);
    expect(PAGE_MARGIN).toBe(8);
    expect(pageOverflow([part(100), part(495)])).toBe(3);
    expect(pageOverflow([part(100)])).toBe(0);
    expect(pageOverflow([part(500)], 0)).toBe(0);
    expect(pageOverflow([part(510)], 2)).toBe(12);
    expect(pageOverflow([])).toBe(0);
    stop();
    layout(500, 530);
    expect(pageOverflow([part(100)])).toBe(30);
    expect(pageOverflow([part(540)])).toBe(48);
  });

  test('page coordinates: the scrolled page counts', () => {
    layout(500);
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(50);
    expect(pageOverflow([part(450)])).toBe(8);
  });
});

describe('shrinkToFit', () => {
  test('shrinks by overflow / perPixel until it fits, the floor or the pass limit', () => {
    layout(500);
    const sizes: number[] = [];
    let size = 100;
    const el = part(0);
    const measure = () => {
      el.dataset.bottom = String(size * 5);
      return [el];
    };
    const set = (next: number) => {
      size = next;
      sizes.push(next);
    };
    // 508 - 500 = 8 -> 98; 490 + 8 fits
    expect(shrinkToFit({ size, floor: 10, passes: 3, perPixel: 4, set, parts: measure })).toBe(98);
    expect(sizes).toEqual([98]);
  });

  test('stops after `passes` sets, at the floor, and when the size does not change', () => {
    layout(500);
    const set = vi.fn();
    const low = () => [part(502)]; // always 10 px too low
    expect(shrinkToFit({ size: 50, floor: 0, passes: 3, perPixel: 4, set, parts: low })).toBe(41);
    expect(set.mock.calls).toEqual([[47], [44], [41]]);
    set.mockClear();
    expect(shrinkToFit({ size: 50, floor: 46, passes: 3, perPixel: 4, set, parts: low })).toBe(46);
    expect(set.mock.calls).toEqual([[47], [46]]);
    set.mockClear();
    const tiny = () => [part(492.6)]; // 0.6 px: floor(50 - 0.15) = 49
    expect(shrinkToFit({ size: 50, floor: 0, passes: 1, perPixel: 4, set, parts: tiny })).toBe(49);
    set.mockClear();
    const edge = () => [part(492.4)]; // under half a pixel: fits
    expect(shrinkToFit({ size: 50, floor: 0, passes: 3, perPixel: 4, set, parts: edge })).toBe(50);
    expect(set).not.toHaveBeenCalled();
    // Already at the floor: the next size is the same, so it stops without setting it.
    expect(shrinkToFit({ size: 50, floor: 50, passes: 3, perPixel: 4, set, parts: low })).toBe(50);
    expect(set).not.toHaveBeenCalled();
  });
});

test('inCompactLesson: inside the compact (phone) lesson layout', () => {
  const outer = document.createElement('div');
  const inner = document.createElement('section');
  outer.append(inner);
  expect(inCompactLesson(inner)).toBe(false);
  outer.className = 'compact-practice';
  expect(inCompactLesson(inner)).toBe(true);
  expect(inCompactLesson(outer)).toBe(true);
});
