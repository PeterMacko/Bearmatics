// Config of the old-vs-new harness (scripts/old-vs-new/run.mjs); never part of `npm test`.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: new URL('../..', import.meta.url).pathname,
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['scripts/old-vs-new/*.harness.tsx'],
    restoreMocks: true,
    testTimeout: 120_000,
  },
});
