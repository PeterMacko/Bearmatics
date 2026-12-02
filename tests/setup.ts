import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach } from 'vitest';
// SCRUM-377: the app writes the screen into the address and goes history.back() for its own
// Back. After the app is gone (after-hooks run last-registered first, so this runs after
// cleanup), let a pending Back land with nobody listening and start the next test at `/`.
// Node's own timer: a test may leave the window's timers faked.
afterEach(async () => {
  // A few turns: a lesson left last steps back over its entry (SCRUM-381), and jsdom lands a
  // history traversal a turn or two later.
  for (let turn = 0; turn < 3; turn++) await sleep(0);
  window.history.replaceState(null, '', '/');
  document.title = '';
});
afterEach(cleanup);
// SCRUM-202: daily play counts live in localStorage; every test starts with none.
afterEach(() => localStorage.clear());
