import { afterEach, expect, test } from 'vitest';
import { REVEAL_MARGIN, revealInPane } from './revealInPane';
import { fakeLayout } from './testing/fakeLayout';

// SCRUM-335 W3c (W2c review follow-up 7): the pane scrolls just enough, keeping the margin.
let layout: ReturnType<typeof fakeLayout> | null = null;
afterEach(() => layout?.stop());

test.each([
  // [item top, item bottom, scrollTop after] for a pane from 100 to 300 scrolled to 50
  ['above', 60, 90, 50 - (100 + REVEAL_MARGIN - 60)],
  ['below', 280, 320, 50 + (320 - 300 + REVEAL_MARGIN)],
  ['inside', 150, 200, 50],
  ['exactly at the margin', 100 + REVEAL_MARGIN, 300 - REVEAL_MARGIN, 50],
] as const)('revealInPane: item %s', (_where, top, bottom, scrollTop) => {
  const pane = document.createElement('div');
  const item = document.createElement('div');
  layout = fakeLayout({
    viewport: { width: 400, height: 800 },
    rect: (el) =>
      el === pane ? { top: 100, bottom: 300 } : el === item ? { top, bottom } : undefined,
  });
  pane.scrollTop = 50;
  // jsdom keeps scrollTop as set (no layout to clamp it).
  revealInPane(pane, item);
  expect(pane.scrollTop).toBe(scrollTop);
});
