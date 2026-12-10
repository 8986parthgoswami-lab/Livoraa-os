import { defineConfig, type PlaywrightTestConfig } from '@playwright/test'

// Browser tests against the real API and the TEST database, with fake data only.
// Run them with scripts\e2e.ps1, which seeds the data and sets the variables below.
const API_PORT = 8010
const WEB_PORT = 4173
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

/**
 * Screen sizes in CSS points. iPhone 17 and 17 Pro Max sizes are taken as 402×874 and 440×956;
 * Settings › Install on this phone shows the real size on a device to confirm them.
 * WebKit here is Playwright's build for Windows: close to Safari, but not an iPhone.
 */
type Project = NonNullable<PlaywrightTestConfig['projects']>[number]
const phone = (name: string, width: number, height: number): Project => ({
  name,
  use: {
    browserName: 'webkit',
    viewport: { width, height },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: IPHONE_UA,
  },
})

export const PROJECTS: Project[] = [
  phone('iphone-se', 375, 667),
  phone('iphone-17', 402, 874),
  phone('iphone-17-pro-max', 440, 956),
  {
    name: 'android-small',
    use: {
      browserName: 'chromium',
      channel: 'msedge',
      viewport: { width: 360, height: 800 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    },
  },
  {
    name: 'ipad',
    use: {
      browserName: 'webkit',
      viewport: { width: 768, height: 1024 },
      deviceScaleFactor: 2,
      hasTouch: true,
    },
  },
  {
    name: 'desktop',
    use: { browserName: 'chromium', channel: 'msedge', viewport: { width: 1440, height: 900 } },
  },
]

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  globalSetup: './e2e/global-setup.ts',
  // One business per screen size; the steps inside a file build on each other.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e.json' }]],
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
  },
  projects: PROJECTS,
  webServer: [
    {
      command: `"${process.env.E2E_PYTHON}" -m uvicorn app.main:app --host 127.0.0.1 --port ${API_PORT}`,
      cwd: '../backend',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      env: {
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? '',
        APP_ENV: 'development',
        ICAL_SYNC_MINUTES: '0',
        OTP_SENDER: 'disabled',
      },
    },
    {
      command: `pnpm exec vite preview --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      env: { VITE_API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
    },
  ],
})
