import { defineConfig } from '@playwright/test';

/** Where the end-to-end build goes (gitignored). */
const E2E_DIST = 'dist-e2e';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  webServer: {
    // The sample build goes to a folder of its own, so the run never touches (or serves) the `dist/` a person built, and
    // a server left running from another build is never taken for this one: a port in use is an error.
    command: `npm run build -- --mode sample --outDir ${E2E_DIST} && npx vite preview --outDir ${E2E_DIST} --port 4173 --strictPort`,
    port: 4173,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 } } },
  ],
});
