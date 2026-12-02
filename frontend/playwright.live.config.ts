import { defineConfig, devices } from "@playwright/test"
import { API_A, API_B, LIVE, WEB_A, WEB_B } from "./e2e-live/ports"

/**
 * Live e2e: the browser talks to REAL backends (embedded Postgres, real migrations, the demo seed), not the fixture mock.
 * Two independent libraries run side by side so export/import can be proven end to end:
 *   A  api :8830, ui http://localhost:3830    seeded with the demo library
 *   B  api :8831, ui http://127.0.0.1:3831    empty
 * The two UIs use different HOSTNAMES on purpose: cookies are per host, not per port, so a shared host would let one
 * library's session cookie overwrite the other's.
 *
 *   npm run e2e:live
 *
 * Needs `uv` and the backend dependencies (cd backend && uv sync). Data lives in .live-e2e/ (git-ignored) and the
 * specs clean up after themselves, so reruns are safe. Specs run serially (one worker): they share two libraries.
 */
const backend = (port: number, dir: string, extra = "") => ({
  command: `uv run python ../frontend/scripts/live-backend.py --port ${port} --pgdata ../frontend/.live-e2e/${dir} ${extra}`.trim(),
  cwd: "../backend",
  env: { BOOKLIB_ADMIN_PASSWORD: LIVE.password },
  url: `http://127.0.0.1:${port}/api/v1/health`,
  reuseExistingServer: !process.env.CI,
  timeout: 240_000,
})

const web = (port: number, apiPort: number, distDir: string) => ({
  command: `node node_modules/next/dist/bin/next dev -p ${port}`,
  env: { BOOKLIB_BACKEND_URL: `http://127.0.0.1:${apiPort}`, NEXT_DIST_DIR: distDir },
  url: `http://127.0.0.1:${port}`,
  reuseExistingServer: !process.env.CI,
  timeout: 180_000,
})

export default defineConfig({
  testDir: "./e2e-live",
  // Not the default `test-results/`: other Playwright runs in this repo wipe that folder when they start.
  outputDir: "./.live-e2e/results",
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: { baseURL: LIVE.a, trace: "retain-on-failure", screenshot: "only-on-failure", acceptDownloads: true },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "tablet", use: { ...devices["iPad (gen 7)"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    backend(API_A, "pg-a"),
    backend(API_B, "pg-b", "--no-seed"),
    web(WEB_A, API_A, ".next-live-a"),
    web(WEB_B, API_B, ".next-live-b"),
  ],
})
