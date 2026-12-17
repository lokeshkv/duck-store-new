import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4319'
export default defineConfig({
  testDir: 'tests/ui',
  workers: 1,
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: 'node src/server.ts',
    url: baseURL + '/api/ducks',
    env: { DUCK_DB: ':memory:', PORT: '4319', HOST: '127.0.0.1' },
    reuseExistingServer: false,
  },
})
