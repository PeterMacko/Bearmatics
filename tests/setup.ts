import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach } from 'vitest';
// SCRUM-377: the app writes the screen into the address and walks the history (its own Back,
// windows' own entries). jsdom keeps one history for a whole test file, so every test starts on
// a fresh entry of its own:
// - after each test (after-hooks run last-registered first, so this runs after cleanup): let a
//   pending history move land with nobody listening;
// - before each test: the same, then a new empty `/` entry on top. A push drops every Forward
//   entry an earlier test left, so `history.length` and Forward start the same whatever ran
//   before; the entries below are earlier tests' empty `/` entries (like a page of another site).
// Node's own timer: a test may leave the window's timers faked.
async function landMoves() {
  // A few turns: jsdom lands a history traversal a turn or two later, and a step over a stale
  // entry can follow it.
  for (let turn = 0; turn < 3; turn++) await sleep(0);
}
beforeEach(async () => {
  await landMoves();
  window.history.pushState(null, '', '/');
  document.title = '';
});
afterEach(async () => {
  await landMoves();
  window.history.replaceState(null, '', '/');
  document.title = '';
});
afterEach(cleanup);
// SCRUM-202: daily play counts live in localStorage; every test starts with none.
afterEach(() => localStorage.clear());
