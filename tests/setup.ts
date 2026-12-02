import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach } from 'vitest';
// SCRUM-377: the app writes the screen into the address and goes history.back() for its own
// Back. After the app is gone (after-hooks run last-registered first, so this runs after
// cleanup; node's own timer, as a test may leave the window's timers faked), let a pending Back land with nobody listening and start the next test at `/`.
afterEach(async () => {
  await sleep(0);
  window.history.replaceState(null, '', '/');
  document.title = '';
});
afterEach(cleanup);
// SCRUM-202: daily play counts live in localStorage; every test starts with none.
afterEach(() => localStorage.clear());
