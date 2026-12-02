import { describe, expect, it, vi } from "vitest"
import { testConnection, type CheckResult } from "./connection-test"

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

function fakeFetch(routes: { me: Response | Error; mcp: Response | Error }) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    const reply = url.includes("/auth/me") ? routes.me : routes.mcp
    if (reply instanceof Error) throw reply
    return reply
  })
}

const byId = (checks: CheckResult[], id: string) => checks.find((c) => c.id === id)

describe("testConnection", () => {
  it("reports success for both checks when the token works", async () => {
    const fetchImpl = fakeFetch({
      me: json(200, { authenticated: true, setup_required: false }),
      mcp: new Response('event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"name":"codex"}}}\n\n', { status: 200, headers: { "content-type": "text/event-stream" } }),
    })
    const checks = await testConnection("cdx_token", fetchImpl)
    expect(byId(checks, "rest")).toMatchObject({ ok: true })
    expect(byId(checks, "mcp")).toMatchObject({ ok: true })
  })

  it("sends the bearer token WITHOUT cookies, so a signed-in browser cannot mask a bad token", async () => {
    const fetchImpl = fakeFetch({ me: json(200, { authenticated: false }), mcp: json(401, {}) })
    await testConnection("cdx_token", fetchImpl)
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.credentials).toBe("omit")
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer cdx_token")
  })

  it("says the token was rejected when the server sees an anonymous caller", async () => {
    const checks = await testConnection("bad", fakeFetch({ me: json(200, { authenticated: false }), mcp: json(401, { error: { code: "unauthorized" } }) }))
    expect(byId(checks, "rest")).toMatchObject({ ok: false, message: expect.stringMatching(/rejected|not recogni[sz]ed/i) })
    expect(byId(checks, "mcp")).toMatchObject({ ok: false, message: expect.stringMatching(/rejected/i) })
  })

  it("explains a 404 on the MCP URL (server not mounted or proxy missing)", async () => {
    const checks = await testConnection("t", fakeFetch({ me: json(200, { authenticated: true }), mcp: json(404, {}) }))
    expect(byId(checks, "mcp")).toMatchObject({ ok: false, message: expect.stringContaining("404") })
  })

  it("reports a network failure per check instead of throwing", async () => {
    const checks = await testConnection("t", fakeFetch({ me: new TypeError("Failed to fetch"), mcp: new TypeError("Failed to fetch") }))
    expect(checks.every((c) => !c.ok)).toBe(true)
    expect(byId(checks, "rest")?.message).toMatch(/reach/i)
  })

  it("refuses to test without a token", async () => {
    const fetchImpl = fakeFetch({ me: json(200, {}), mcp: json(200, {}) })
    const checks = await testConnection("  ", fetchImpl)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(checks).toHaveLength(1)
    expect(checks[0]).toMatchObject({ ok: false })
  })
})
