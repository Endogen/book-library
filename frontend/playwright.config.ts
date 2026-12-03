import { defineConfig, devices } from "@playwright/test"
import { ensureFakeVideo } from "./e2e-camera/fake-video"

/**
 * Smoke e2e on three form factors. The app talks to the fixture-backed mock API:
 *   - the Next server (SSR first paint) reaches it through BOOKLIB_BACKEND_URL,
 *   - the browser's `/api/v1/*` calls are intercepted per test (e2e/support/mock-api.ts).
 * Dedicated ports so a developer's `npm run dev` / `dev:mock` never collides.
 */
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3200)
const MOCK_PORT = Number(process.env.E2E_MOCK_PORT ?? 8200)
/** A second app + mock serving a 64-book library, for specs that need a full shelf or a long page (`e2e/support/big-library.ts`). */
const BIG_WEB_PORT = WEB_PORT + 1
const BIG_MOCK_PORT = MOCK_PORT + 1

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "tablet", use: { ...devices["iPad (gen 7)"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    {
      // Chromium with a fake camera that films a barcode: the add wizard's live scanner, end to end.
      name: "camera",
      testDir: "./e2e-camera",
      use: {
        ...devices["Pixel 7"],
        permissions: ["camera"],
        launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${ensureFakeVideo()}`] },
      },
    },
  ],
  webServer: [
    {
      command: "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON mock-server/server.ts",
      env: { PORT: String(MOCK_PORT) },
      url: `http://127.0.0.1:${MOCK_PORT}/api/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: `node node_modules/next/dist/bin/next dev -p ${WEB_PORT}`,
      env: { BOOKLIB_BACKEND_URL: `http://127.0.0.1:${MOCK_PORT}`, NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? ".next-e2e", E2E: "1" },
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON mock-server/server.ts",
      env: { PORT: String(BIG_MOCK_PORT), MOCK_BOOKS: "64" },
      url: `http://127.0.0.1:${BIG_MOCK_PORT}/api/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: `node node_modules/next/dist/bin/next dev -p ${BIG_WEB_PORT}`,
      env: { BOOKLIB_BACKEND_URL: `http://127.0.0.1:${BIG_MOCK_PORT}`, NEXT_DIST_DIR: `${process.env.E2E_DIST_DIR ?? ".next-e2e"}-big`, E2E: "1" },
      url: `http://localhost:${BIG_WEB_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
