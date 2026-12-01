import process from 'node:process';
import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Isolated developer checks; never silently reuse a different build/server.
export default defineConfig(base, {
  outputDir: process.env.DEVELOPER_OUTPUT_DIR || './test-results/developer',
  workers: 2,
  use: { baseURL: 'http://127.0.0.1:4186', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    // Accounts (SCRUM-97) need the real server and a local database: wrangler dev on :4187.
    ...(['chromium', 'firefox'] as const).map((browserName) => ({
      name: `accounts-${browserName}`,
      testDir: './tests/e2e-accounts',
      use: { browserName, baseURL: 'http://127.0.0.1:4187' },
    })),
  ],
  webServer: [
    {
      command: 'npm run preview -- --port 4186 --strictPort',
      url: 'http://127.0.0.1:4186',
      reuseExistingServer: false,
    },
    {
      command: 'bash scripts/accounts-server.sh 4187',
      url: 'http://127.0.0.1:4187/api/health',
      reuseExistingServer: false,
      timeout: 120_000,
    },
    // SCRUM-372/373: the local 2-player rooms server (tests/e2e/duo.spec.ts, ?rooms=ws://127.0.0.1:8790).
    {
      // SCRUM-368 crfix3: all test workers connect from 127.0.0.1 (one client), so this server
      // runs without the per-client limits (preview env + this var + loopback only; see
      // rooms/guard.ts `limitsOff`). `npm run rooms:dev` alone keeps the real limits.
      command: 'npm run rooms:dev -- --var ROOMS_LOCAL_NO_LIMITS:1',
      url: 'http://127.0.0.1:8790/health',
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
