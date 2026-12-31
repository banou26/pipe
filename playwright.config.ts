import { defineConfig } from '@playwright/test'

import { FAKE, REAL } from './tests/browser/ports.ts'

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  workers: 2,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: FAKE,
    locale: 'en-US',
    timezoneId: 'America/New_York',
    channel: 'chromium',
    headless: true,
    screenshot: 'only-on-failure',
    // No page of a test reaches past this computer: every other host fails to resolve, whatever a test's routes miss.
    launchOptions: {
      args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
      // A person's browser opens one window for a press, and Playwright's any number.
      ignoreDefaultArgs: ['--disable-popup-blocking'],
    },
  },
  webServer: ([['build-fake', FAKE], ['build', REAL]] as const).map(([folder, url]) => (
    { command: `vp preview --outDir ${folder} --port ${new URL(url).port} --strictPort`, url, stdout: 'ignore', stderr: 'pipe' }
  )),
})
