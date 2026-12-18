import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  workers: 3,
  preserveOutput: 'failures-only',
  projects: [
    { name: 'api', testMatch: 'api.spec.ts' },
    {
      name: 'chromium',
      testIgnore: 'api.spec.ts',
      use: {
        browserName: 'chromium',
        launchOptions: { executablePath: process.env.CHROMIUM_PATH },
        reducedMotion: 'reduce',
        trace: 'retain-on-failure',
      },
    },
  ],
})
