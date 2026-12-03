/** "Test the connection" for the connect guide: does this token work over REST, and does the MCP endpoint answer? */
import { withBase } from "@/lib/base-path"


export interface CheckResult {
  id: "rest" | "mcp" | "input"
  label: string
  ok: boolean
  message: string
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

const NETWORK = "Could not reach the server."

async function bodyOf(res: Response): Promise<string> {
  try {
    return await res.text()
  } catch {
    return ""
  }
}

/** `/auth/me` with the bearer ONLY: cookies are omitted so a signed-in browser cannot make a bad token look fine. */
async function checkRest(token: string, fetchImpl: FetchLike): Promise<CheckResult> {
  const label = "REST API"
  try {
    const res = await fetchImpl(withBase("/api/v1/auth/me"), { credentials: "omit", headers: { authorization: `Bearer ${token}`, accept: "application/json" } })
    if (!res.ok) return { id: "rest", label, ok: false, message: `The server answered ${res.status}.` }
    const data = (await res.json().catch(() => null)) as { authenticated?: boolean } | null
    return data?.authenticated
      ? { id: "rest", label, ok: true, message: "Token accepted. Write endpoints will work." }
      : { id: "rest", label, ok: false, message: "The token was not recognised: it may be mistyped or revoked." }
  } catch {
    return { id: "rest", label, ok: false, message: NETWORK }
  }
}

const INITIALIZE = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "codex-settings-check", version: "1" } },
}

function interpretMcp(status: number, text: string): Omit<CheckResult, "id" | "label"> {
  if (status === 401 || status === 403) return { ok: false, message: "The MCP endpoint rejected the token." }
  if (status === 404) return { ok: false, message: "The MCP endpoint answered 404. The MCP server may not be running behind this address." }
  if (status >= 200 && status < 300 && text.includes('"result"')) return { ok: true, message: "The MCP server answered the handshake." }
  return { ok: false, message: `The MCP endpoint answered ${status} without a valid handshake.` }
}

async function checkMcp(token: string, fetchImpl: FetchLike): Promise<CheckResult> {
  const label = "MCP endpoint"
  try {
    const res = await fetchImpl("/mcp", {
      method: "POST",
      credentials: "omit",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify(INITIALIZE),
    })
    return { id: "mcp", label, ...interpretMcp(res.status, await bodyOf(res)) }
  } catch {
    return { id: "mcp", label, ok: false, message: NETWORK }
  }
}

export async function testConnection(token: string, fetchImpl: FetchLike = (url, init) => fetch(url, init)): Promise<CheckResult[]> {
  const bearer = token.trim()
  if (!bearer) return [{ id: "input", label: "Token", ok: false, message: "Paste a token first. Create one above if you have none." }]
  return Promise.all([checkRest(bearer, fetchImpl), checkMcp(bearer, fetchImpl)])
}
