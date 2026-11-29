import { defineConfig, devices } from '@playwright/test';

/** Opt-in config for the isolated Spring-backed R15.11 acceptance run. */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'line',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.CASAHOST_R15111_WEB_URL ?? 'http://localhost:3002',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
