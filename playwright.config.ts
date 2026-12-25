import { defineConfig, devices } from '@playwright/test';

const url = 'http://localhost:4173';

export default defineConfig({
  testDir: 'tests/browser',
  timeout: 60_000,
  workers: process.env.CI ? 1 : 3,
  use: { baseURL: url },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] } } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    url,
    env: { LIBRARY_DATA: 'memory' },
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
