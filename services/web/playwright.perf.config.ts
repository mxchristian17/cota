import { defineConfig, devices } from '@playwright/test'

/**
 * Banco de pruebas de rendimiento, opt-in: no corre con `npm run test:e2e` (otra carpeta). Uso:
 * `npx playwright test -c playwright.perf.config.ts` (ver CONTRIBUTING.md).
 */
const port = Number(process.env.PERF_PORT ?? 5198)

export default defineConfig({
  testDir: './tests/perf',
  timeout: 45 * 60_000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'off',
    launchOptions: { args: ['--enable-precise-memory-info', ...(process.env.PERF_CHROME_ARGS?.split(' ') ?? [])] },
  },
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !!process.env.PERF_REUSE,
    timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
