import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the Firebase emulators:
 *   npm run test:e2e
 * which starts the Auth and Firestore emulators, then the Vite dev server.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npx vite --port 5174 --strictPort --bypass-lock',
    url: 'http://localhost:5174',
    reuseExistingServer: !process.env.CI,
    env: { VITE_USE_EMULATORS: 'true' },
  },
});
