import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  timeout: 60000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4190',
    channel: process.env.PBC_TEST_CHANNEL,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
})
