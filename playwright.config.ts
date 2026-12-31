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
    timezoneId: 'America/New_York',
    channel: 'chromium',
    headless: true,
    screenshot: 'only-on-failure',
    // No page of a test reaches past this computer: every other host fails to resolve, whatever a test's routes miss.
    launchOptions: { args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] },
  },
  // The build with a stand-in for FKN, and the real one.
  webServer: [['build-fake', 4631], ['build', 4635]].map(([folder, port]) => (
    { command: `vp preview --outDir ${folder} --port ${port} --strictPort`, url: `http://localhost:${port}`, stdout: 'ignore', stderr: 'pipe' }
  )),
})
