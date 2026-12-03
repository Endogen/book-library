/**
 * Shared plumbing of the live-contract tests (`*live-contract.test.ts`). Not a test file itself.
 *
 * The tests run only when BOOKLIB_LIVE_URL names a real backend; they log in as the owner with
 * BOOKLIB_LIVE_PASSWORD (default: the dev seed's password).
 */
export const LIVE_BASE = process.env.BOOKLIB_LIVE_URL?.replace(/\/$/, "")
export const LIVE_PASSWORD = process.env.BOOKLIB_LIVE_PASSWORD ?? "codex-dev-password"

export interface LiveResponse {
  status: number
  body: unknown
}

export async function liveCall(method: string, path: string, body?: unknown, cookie?: string): Promise<LiveResponse> {
  const res = await fetch(`${LIVE_BASE}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

export async function liveOwnerCookie(): Promise<string> {
  const res = await fetch(`${LIVE_BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: LIVE_PASSWORD }),
  })
  const cookie = res.headers.get("set-cookie")?.split(";")[0]
  if (!cookie) throw new Error(`owner login failed with ${res.status}`)
  return cookie
}

/** Fails the test with the response body when the status is not the expected one, and returns the body. */
export function expectStatus(res: LiveResponse, status: number): unknown {
  if (res.status !== status) throw new Error(`expected ${status}, got ${res.status}: ${JSON.stringify(res.body)}`)
  return res.body
}
