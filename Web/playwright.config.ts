import { defineConfig, devices } from '@playwright/test';
import { ADMIN_E2E_URL } from './e2e/support/admin-env';
import { PUBLIC_E2E_URL } from './e2e/support/public-env';

/**
 * End-to-end tests of the production setup: the built app (npm run build) served by the API
 * from one origin. Each run starts two servers with fresh databases in the temp folder, seeded
 * from the committed data: public search (e2e/support/public-env.ts) and staff flows, with sign-in
 * on (e2e/support/admin-env.ts). Their ports are the checkout's: :3200 and :3100 in the main
 * checkout, the slot's in a worktree (`npm run ports`). A developer's own server and database are
 * never used.
 *   npm run test:e2e        (builds first; from the repo root, which sets this checkout's ports)
 * First run: `npx playwright install chromium`.
 */
const webgl = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  // One browser at a time: software WebGL (SwiftShader) is CPU-heavy and two maps at once starve each other.
  workers: 1,
  retries: 0,
  // CI also writes the HTML report, uploaded with the traces when a run fails (.github/workflows/check.yml).
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: PUBLIC_E2E_URL,
    // Avoid every fresh test context precaching the full dist/ bundle over HTTP/1.1; offline.spec.ts opts back in.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    geolocation: { latitude: 33.749, longitude: -84.388 },
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], launchOptions: webgl } },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, launchOptions: webgl },
    },
  ],
  webServer: [
    // Public search: sign-in off, a fresh throwaway database, PUBLIC_E2E_PORT. Never reused, so a stale
    // server can't stand in for the code under test. Plain tsx, not `tsx watch`: Playwright gives
    // the server an open stdin pipe, and on Windows `tsx watch` never starts the app with one.
    {
      command: 'npx tsx e2e/support/public-server.ts',
      url: `${PUBLIC_E2E_URL}/health`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    // Staff flows (admin.spec.ts): sign-in on, a fresh throwaway database in the temp folder, port
    // ADMIN_E2E_PORT. Never reused, so every run starts from the committed seed data.
    {
      command: 'npx tsx e2e/support/admin-server.ts',
      url: `${ADMIN_E2E_URL}/health`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
