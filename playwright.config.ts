import { defineConfig } from '@playwright/test'
import { installedBrowser } from './scripts/browser.ts'

export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  timeout: 60000,
  expect: { timeout: 12000 },
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4187',
    viewport: { width: 1366, height: 900 },
    launchOptions: { executablePath: installedBrowser(), chromiumSandbox: process.platform === 'win32' },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    url: 'http://127.0.0.1:4187/api/config',
    command:
      'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4187 --strictPort --bypass-lock --mode test',
    env: { PICOTANE_LOCAL_DIR: '.tmp/e2e-' + Date.now() },
    timeout: 90000,
  },
})
