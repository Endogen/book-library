import { afterEach, describe, expect, it, vi } from "vitest"

async function loadConfig(env: Record<string, string>) {
  vi.resetModules()
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  return (await import("../next.config")).default
}

describe("next.config (the server build)", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("proxies /api, /mcp and llms.txt to the backend named at build time", async () => {
    const config = await loadConfig({ BOOKLIB_BACKEND_URL: "http://backend:8000/" })
    const rewrites = await config.rewrites?.()
    expect(rewrites).toEqual([
      { source: "/api/:path*", destination: "http://backend:8000/api/:path*" },
      { source: "/mcp/:path*", destination: "http://backend:8000/mcp/:path*" },
      { source: "/llms.txt", destination: "http://backend:8000/llms.txt" },
    ])
  })

  it("is a plain build unless a container image asks for the self-contained one", async () => {
    expect((await loadConfig({ NEXT_STANDALONE: "" })).output).toBeUndefined()
    expect((await loadConfig({ NEXT_STANDALONE: "1" })).output).toBe("standalone")
  })

  it("keeps the standalone switch away from the browser-only demo, which is a static export", async () => {
    const config = await loadConfig({ NEXT_PUBLIC_DEMO: "1", NEXT_STANDALONE: "1" })
    expect(config.output).toBe("export")
  })

  it("keeps /mcp/'s trailing slash on the server, but lets the export's router add the slash its pages need", async () => {
    // `skipTrailingSlashRedirect` also stops Next's client from normalising hrefs (`__NEXT_MANUAL_TRAILING_SLASH`), so in the
    // export `router.push("/add/photo?step=read")` fetched `add/photo.txt`, a 404 on a static host, and lost the picked photo.
    expect((await loadConfig({})).skipTrailingSlashRedirect).toBe(true)
    const demo = await loadConfig({ NEXT_PUBLIC_DEMO: "1" })
    expect(demo.trailingSlash).toBe(true)
    expect(demo.skipTrailingSlashRedirect).toBeFalsy()
  })

  it("pins the site to https with HSTS", async () => {
    const headers = await (await loadConfig({})).headers?.()
    expect(headers?.[0].headers).toContainEqual({ key: "Strict-Transport-Security", value: expect.stringContaining("max-age=") })
  })
})

describe("next.config (Content-Security-Policy)", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("sends the policy with every server response", async () => {
    const headers = await (await loadConfig({})).headers?.()
    const csp = headers?.[0].headers.find((h) => h.key === "Content-Security-Policy")
    expect(csp?.value).toContain("default-src 'self'")
  })
})
