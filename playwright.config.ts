import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/ui',
  workers: 1,
  use: {
    browserName: 'chromium',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
})
