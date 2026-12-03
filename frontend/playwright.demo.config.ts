import { defineConfig, devices } from "@playwright/test"

/**
 * The browser-only demo, as exported (`npm run build:demo`) and served the way GitHub Pages serves it
 * (scripts/serve-demo.mjs): no Next server, no backend, no mocked network — the service worker answers the API.
 *   npm run build:demo && npm run test:demo
 */
const PORT = Number(process.env.E2E_DEMO_PORT ?? 4300)
/** Where the export is mounted; the same variable builds it (scripts/build-demo.mjs) and serves it (scripts/serve-demo.mjs). */
const BASE = `${(process.env.DEMO_BASE_PATH ?? "/book-library").replace(/\/$/, "")}/`

export default defineConfig({
  testDir: "./e2e-demo",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { baseURL: `http://localhost:${PORT}${BASE}`, trace: "retain-on-failure", screenshot: "only-on-failure", serviceWorkers: "allow" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "node scripts/serve-demo.mjs",
    env: { PORT: String(PORT) },
    url: `http://localhost:${PORT}${BASE}`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
})
