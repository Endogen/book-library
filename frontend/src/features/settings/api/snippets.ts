/** Connect-guide snippet generators. Pure: the origin comes from `window.location`, the token from the user. */

export const MCP_SERVER_NAME = "codex"
export const TOKEN_PLACEHOLDER = "<YOUR_API_TOKEN>"

const trimOrigin = (origin: string) => origin.replace(/\/+$/, "")

/** Streamable HTTP endpoint, also reachable through the web app's proxy (docs/MCP.md). */
export const mcpUrl = (origin: string) => `${trimOrigin(origin)}/mcp`
export const llmsUrl = (origin: string) => `${trimOrigin(origin)}/llms.txt`
export const apiBaseUrl = (origin: string) => `${trimOrigin(origin)}/api/v1`
export const docsUrl = (origin: string) => `${trimOrigin(origin)}/api/docs`
export const openApiUrl = (origin: string) => `${trimOrigin(origin)}/api/openapi.json`

export type ClientId = "claude-code" | "claude-desktop" | "claude-desktop-local" | "cursor" | "generic" | "rest"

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
      note: "For a Codex server on another machine. The mcp-remote bridge (needs Node.js) relays Claude Desktop's stdio to Codex over HTTP. The header lives in env because it contains a space. On a paid plan you can instead add a remote connector with this URL and header.",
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
      id: "claude-desktop-local",
      label: "Claude Desktop (same machine)",
      language: "json",
      target: "claude_desktop_config.json",
      note: "When Codex runs on the machine Claude Desktop runs on, start the stdio server directly: no token is needed because whoever can start the process already owns the database. Replace the two placeholders with your paths and credentials.",
      code: pretty({
        mcpServers: {
          [MCP_SERVER_NAME]: {
            command: "uv",
            args: ["run", "--directory", "<PATH_TO>/book-library/backend", "python", "-m", "booklib.mcp_stdio"],
            env: { BOOKLIB_DATABASE_URL: "postgresql://codex:<PASSWORD>@127.0.0.1:5432/codex" },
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

/** What an agent can do, from docs/MCP.md section 4. */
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
      { name: "collection_overview", blurb: "Totals, reading split, top authors and tags. Call it first." },
      { name: "search_books", blurb: "Filter and free-text search with pagination." },
      { name: "get_book", blurb: "One full record by id or barcode." },
      { name: "list_facets", blurb: "Exact tag, author and category spellings with counts." },
      { name: "find_duplicates", blurb: "Same title and author, near-identical barcodes." },
      { name: "list_providers", blurb: "Which metadata sources are enabled. Never secrets." },
    ],
  },
  {
    title: "Analytics",
    summary: "Ask questions of the collection.",
    tools: [
      { name: "analytics_query", blurb: "Counts, sums, averages, time series, comparisons." },
      { name: "analytics_catalog", blurb: "Every measure, dimension and filter field." },
      { name: "get_insights", blurb: "Ranked plain-language observations." },
      { name: "get_data_quality_report", blurb: "Missing or inconsistent data, with examples." },
      { name: "get_goals", blurb: "Yearly reading and buying goals with progress." },
    ],
  },
  {
    title: "Catalogue",
    summary: "Put books on the shelves. It never guesses.",
    tools: [
      { name: "add_book_by_barcode", blurb: "Look up and create; ambiguous hits come back as candidates." },
      { name: "batch_add_books_by_barcode", blurb: "Up to 50 codes, partial failure never stops the rest." },
      { name: "add_book_from_candidate", blurb: "Create from a lookup candidate, cover included." },
      { name: "add_book", blurb: "Create from fields you know." },
      { name: "lookup_barcode / lookup_text", blurb: "See what providers say before adding." },
    ],
  },
  {
    title: "Curate",
    summary: "Keep records tidy. Destructive tools ask first.",
    tools: [
      { name: "update_book", blurb: "Partial update; clear_fields empties fields." },
      { name: "delete_book", blurb: "Only with confirm=true, otherwise a preview." },
      { name: "add_tags / remove_tags", blurb: "Bulk tag edits with per-book results." },
      { name: "set_categories", blurb: "Replace categories on one or many books." },
      { name: "set_reading_status / rate_book", blurb: "Status with consistent dates; rating 0 to 5." },
    ],
  },
  {
    title: "Value and backup",
    summary: "Prices and data in or out.",
    tools: [
      { name: "refresh_live_price", blurb: "Ask price providers for the current price." },
      { name: "export_collection", blurb: "A signed 10-minute link to a .codex archive." },
      { name: "import_books_from_csv_text", blurb: "Goodreads or generic CSV; dry run by default." },
    ],
  },
]
