import { defineConfig } from '@playwright/test';

/** Separate API-mode E2E build so route-interception specs run against the real HTTP client. */
const E2E_API_DIST = 'dist-e2e-api';

export default defineConfig({
  testDir: 'e2e-api',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4174',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run build -- --outDir ${E2E_API_DIST} && npx vite preview --outDir ${E2E_API_DIST} --port 4174 --strictPort`,
    env: {
      VITE_DATA_MODE: 'api',
      VITE_DATA_URL: 'same-origin',
      VITE_AUTH_MODE: 'session',
      VITE_PREFS: 'local',
    },
    port: 4174,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 } } },
  ],
});
