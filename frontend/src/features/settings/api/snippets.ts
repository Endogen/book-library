/** Connect-guide snippet generators. Pure: the origin comes from `window.location`, the token from the user. */

export const MCP_SERVER_NAME = "codex"
export const TOKEN_PLACEHOLDER = "<YOUR_API_TOKEN>"

const trimOrigin = (origin: string) => origin.replace(/\/+$/, "")

/** The backend mounts FastMCP at `/mcp/` (Next must not strip the slash; see next.config.ts). */
export const mcpUrl = (origin: string) => `${trimOrigin(origin)}/mcp/`
export const apiBaseUrl = (origin: string) => `${trimOrigin(origin)}/api/v1`
export const docsUrl = (origin: string) => `${trimOrigin(origin)}/api/docs`
export const openApiUrl = (origin: string) => `${trimOrigin(origin)}/api/openapi.json`

export type ClientId = "claude-code" | "claude-desktop" | "cursor" | "generic" | "rest"

export interface Snippet {
  id: ClientId
  label: string
  language: "bash" | "json"
  /** Where to put it ("Run in a terminal", "claude_desktop_config.json"). */
  target: string
  note: string
  code: string
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2)

interface Inputs {
  origin: string
  token?: string
}

export function buildSnippets({ origin, token }: Inputs): Snippet[] {
  const secret = token?.trim() || TOKEN_PLACEHOLDER
  const url = mcpUrl(origin)
  const bearer = `Bearer ${secret}`
  return [
    {
      id: "claude-code",
      label: "Claude Code",
      language: "bash",
      target: "Run once in a terminal",
      note: "Registers Codex as an HTTP MCP server for Claude Code. Add --scope user to use it in every project.",
      code: `claude mcp add --transport http ${MCP_SERVER_NAME} ${url} --header "Authorization: ${bearer}"`,
    },
    {
      id: "claude-desktop",
      label: "Claude Desktop",
      language: "json",
      target: "claude_desktop_config.json (Settings, Developer, Edit config)",
      note: "Claude Desktop speaks stdio, so the mcp-remote bridge (needs Node.js) relays to Codex. The header lives in env because it contains a space.",
      code: pretty({
        mcpServers: {
          [MCP_SERVER_NAME]: {
            command: "npx",
            args: ["-y", "mcp-remote", url, "--header", "Authorization:${CODEX_AUTH}"],
            env: { CODEX_AUTH: bearer },
          },
        },
      }),
    },
    {
      id: "cursor",
      label: "Cursor",
      language: "json",
      target: "~/.cursor/mcp.json (or .cursor/mcp.json in a project)",
      note: "Cursor connects to remote servers directly.",
      code: pretty({ mcpServers: { [MCP_SERVER_NAME]: { url, headers: { Authorization: bearer } } } }),
    },
    {
      id: "generic",
      label: "Other MCP clients",
      language: "json",
      target: "Your client's MCP server list",
      note: "Any client with streamable-HTTP support. For stdio-only clients use the mcp-remote bridge shown for Claude Desktop.",
      code: pretty({ mcpServers: { [MCP_SERVER_NAME]: { type: "http", url, headers: { Authorization: bearer } } } }),
    },
    {
      id: "rest",
      label: "REST (curl)",
      language: "bash",
      target: "Any shell",
      note: "The same token works on every write endpoint of the REST API. Reads are public.",
      code: [
        `# search the collection`,
        `curl -s -H "Authorization: ${bearer}" "${apiBaseUrl(origin)}/books?q=dune&limit=5"`,
        ``,
        `# add a book`,
        `curl -s -X POST "${apiBaseUrl(origin)}/books" \\`,
        `  -H "Authorization: ${bearer}" -H "Content-Type: application/json" \\`,
        `  -d '{"title": "Dune", "authors": ["Frank Herbert"]}'`,
      ].join("\n"),
    },
  ]
}

/** What an agent can do, straight from ARCHITECTURE.md section 7. */
export interface ToolGroup {
  title: string
  summary: string
  tools: { name: string; blurb: string }[]
}

export const TOOL_GROUPS: readonly ToolGroup[] = [
  {
    title: "Find and read",
    summary: "Look around the shelves.",
    tools: [
      { name: "search_books", blurb: "Full-text and typo-tolerant search with filters." },
      { name: "get_book", blurb: "One book with files and price history." },
      { name: "list_facets", blurb: "Tags, authors, categories, languages with counts." },
      { name: "top_books", blurb: "Highest rated, longest, most valuable." },
    ],
  },
  {
    title: "Catalogue",
    summary: "Put books on the shelves.",
    tools: [
      { name: "add_book_by_barcode", blurb: "Look up an ISBN and create the book; asks when ambiguous." },
      { name: "add_book", blurb: "Create a book from fields you provide." },
      { name: "lookup_barcode", blurb: "Compare what every provider knows about a code." },
      { name: "lookup_text", blurb: "Find candidates from a title and author." },
    ],
  },
  {
    title: "Curate",
    summary: "Keep records tidy.",
    tools: [
      { name: "update_book", blurb: "Change any field." },
      { name: "add_tags / remove_tags", blurb: "Organise with tags." },
      { name: "set_reading_status", blurb: "Unread, reading, read, abandoned." },
      { name: "rate_book", blurb: "Personal rating, 0 to 5." },
      { name: "delete_book", blurb: "Needs confirm=true." },
      { name: "find_duplicates", blurb: "Probable duplicate records." },
    ],
  },
  {
    title: "Value and insight",
    summary: "Ask questions of the collection.",
    tools: [
      { name: "refresh_live_price", blurb: "Current price and availability." },
      { name: "collection_stats", blurb: "Counts, spend and distributions by topic." },
      { name: "list_providers", blurb: "Which sources are enabled." },
      { name: "export_collection", blurb: "A .codex backup as base64 or a short-lived link." },
    ],
  },
]
