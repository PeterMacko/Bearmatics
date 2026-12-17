import { expect, test } from 'vitest';
import { isPocHost, showHoneyPoc } from './pocGate';

test('live never shows the POC page', () => {
  expect(isPocHost('bearmatics.pro22.workers.dev')).toBe(false);
  expect(showHoneyPoc('/poc/honey', 'bearmatics.pro22.workers.dev')).toBe(false);
});

test('a branch preview and this machine show it', () => {
  expect(
    showHoneyPoc('/poc/honey', 'feat-scrum-461-honey-streak-bearmatics.pro22.workers.dev'),
  ).toBe(true);
  expect(showHoneyPoc('/poc/honey', 'localhost')).toBe(true);
  expect(showHoneyPoc('/poc/honey/', '127.0.0.1')).toBe(true);
});

test('other hosts and other paths do not', () => {
  expect(isPocHost('bearmatics.pro22.workers.dev.example.com')).toBe(false);
  expect(isPocHost('x-bearmatics.pro22.workers.dev.evil.com')).toBe(false);
  expect(isPocHost('example.com')).toBe(false);
  expect(showHoneyPoc('/', 'localhost')).toBe(false);
  expect(showHoneyPoc('/poc/honey/x', 'localhost')).toBe(false);
  expect(showHoneyPoc('/about', 'feat-x-bearmatics.pro22.workers.dev')).toBe(false);
});
