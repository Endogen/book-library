import { describe, expect, it } from "vitest"
import { TOKEN_PLACEHOLDER, apiBaseUrl, buildSnippets, docsUrl, mcpUrl } from "./snippets"

const ORIGIN = "https://library.example.org"
const TOKEN = "cdx_abc123_DEF-456"

const byId = (token?: string) => Object.fromEntries(buildSnippets({ origin: ORIGIN, token }).map((s) => [s.id, s]))

describe("urls", () => {
  it("derives the MCP and REST endpoints from the page origin, as documented in docs/MCP.md", () => {
    expect(mcpUrl(ORIGIN)).toBe("https://library.example.org/mcp")
    expect(apiBaseUrl(ORIGIN)).toBe("https://library.example.org/api/v1")
    expect(docsUrl(ORIGIN)).toBe("https://library.example.org/api/docs")
  })
  it("tolerates a trailing slash on the origin", () => {
    expect(mcpUrl(`${ORIGIN}/`)).toBe("https://library.example.org/mcp")
  })
})

describe("buildSnippets", () => {
  it("lists every supported client", () => {
    expect(Object.keys(byId())).toEqual(["claude-code", "claude-desktop", "claude-desktop-local", "cursor", "generic", "rest"])
  })

  it("Claude Code: the one-line `claude mcp add` command", () => {
    expect(byId(TOKEN)["claude-code"].code).toBe(
      `claude mcp add --transport http codex https://library.example.org/mcp --header "Authorization: Bearer ${TOKEN}"`,
    )
  })

  it("uses a visible placeholder until a token is supplied, and never the real one afterwards leaking elsewhere", () => {
    expect(byId()["claude-code"].code).toContain(`Bearer ${TOKEN_PLACEHOLDER}`)
    expect(byId(TOKEN)["claude-code"].code).not.toContain(TOKEN_PLACEHOLDER)
  })

  it("treats a blank token like none", () => {
    expect(byId("   ")["claude-code"].code).toContain(TOKEN_PLACEHOLDER)
  })

  it.each(["claude-desktop", "cursor", "generic"])("%s is valid JSON that points at the MCP URL with the bearer header", (id) => {
    const parsed = JSON.parse(byId(TOKEN)[id].code) as { mcpServers: { codex: Record<string, unknown> } }
    const server = parsed.mcpServers.codex
    expect(JSON.stringify(server)).toContain("https://library.example.org/mcp")
    expect(JSON.stringify(server)).toContain(`Bearer ${TOKEN}`)
  })

  it("Claude Desktop goes through the mcp-remote bridge and keeps the space-containing header in env", () => {
    const parsed = JSON.parse(byId(TOKEN)["claude-desktop"].code) as { mcpServers: { codex: { command: string; args: string[]; env: Record<string, string> } } }
    const server = parsed.mcpServers.codex
    expect(server.command).toBe("npx")
    expect(server.args).toContain("mcp-remote")
    expect(server.args.join(" ")).not.toContain("Bearer ")
    expect(Object.values(server.env)).toContain(`Bearer ${TOKEN}`)
  })

  it("the same-machine Claude Desktop config is stdio and needs no token", () => {
    const code = byId(TOKEN)["claude-desktop-local"].code
    expect(code).not.toContain(TOKEN)
    expect(JSON.parse(code).mcpServers.codex.args).toContain("booklib.mcp_stdio")
  })

  it("the curl example targets the REST base with the bearer header", () => {
    const code = byId(TOKEN).rest.code
    expect(code).toContain("https://library.example.org/api/v1/books")
    expect(code).toContain(`Authorization: Bearer ${TOKEN}`)
  })

  it("tells the user where each config goes", () => {
    const snippets = byId()
    expect(snippets["claude-desktop"].target).toMatch(/claude_desktop_config\.json/)
    expect(snippets.cursor.target).toMatch(/mcp\.json/)
  })
})
