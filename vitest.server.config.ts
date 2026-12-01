import { defineConfig } from 'vitest/config';
// Server (Worker) tests: Node environment, separate from the jsdom app tests.
// rooms/: the 2-player rooms Worker (SCRUM-368); `npm run test:rooms` runs only those.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['worker/**/*.test.ts', 'rooms/**/*.test.ts'],
    restoreMocks: true,
    testTimeout: 30_000,
  },
});
