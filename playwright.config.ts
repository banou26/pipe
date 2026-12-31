import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  workers: 2,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: 'http://localhost:4631',
    locale: 'en-US',
    channel: 'chromium',
    headless: true,
    screenshot: 'only-on-failure',
    // No page of a test reaches past this computer: every other host fails to resolve, whatever a test's routes miss.
    launchOptions: { args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] },
  },
  webServer: { command: 'vp preview --mode fake --outDir build-fake --port 4631 --strictPort', url: 'http://localhost:4631', stdout: 'ignore', stderr: 'pipe' },
})
