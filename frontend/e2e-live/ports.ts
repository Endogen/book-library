/** Where the live e2e libraries run. Plain constants: imported by the Playwright config and the specs. */
export const API_A = Number(process.env.E2E_LIVE_API_A ?? 8830)
export const API_B = Number(process.env.E2E_LIVE_API_B ?? 8831)
export const WEB_A = Number(process.env.E2E_LIVE_WEB_A ?? 3830)
export const WEB_B = Number(process.env.E2E_LIVE_WEB_B ?? 3831)

export const LIVE = {
  /** Different hostnames on purpose: cookies are per host, not per port. */
  a: `http://localhost:${WEB_A}`,
  b: `http://127.0.0.1:${WEB_B}`,
  password: process.env.BOOKLIB_ADMIN_PASSWORD ?? "codex-dev-password",
}
