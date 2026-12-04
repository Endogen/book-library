/**
 * Standalone mock of the Codex backend (`npm run mock`), serving the /api/v1 contract
 * from fixtures/ so the real UI runs end to end without the real backend.
 *
 *   PORT=8000 MOCK_PASSWORD=codex MOCK_SETUP=1 MOCK_LATENCY_MS=150 MOCK_BOOKS=2000 npm run mock
 *   BOOKLIB_BACKEND_URL=http://127.0.0.1:8000 npm run dev
 *
 * Node >= 22.6 runs TypeScript directly, hence the explicit .ts import extensions.
 */
import { createServer, type IncomingMessage } from "node:http"
import { createMockApi, type MockResponse } from "../fixtures/mock-api.ts"
import { generateBooks } from "../fixtures/generate.ts"
import { readSampleFile } from "../fixtures/node-samples.ts"
import { readUpload } from "../fixtures/transfer.ts"

const port = Number(process.env.PORT ?? 8000)
const latency = Number(process.env.MOCK_LATENCY_MS ?? 0)
// MOCK_BOOKS=2000 serves a generated library of that size (fixture books first) to exercise the views at scale.
const generated = Number(process.env.MOCK_BOOKS ?? 0)
const api = createMockApi({
  password: process.env.MOCK_PASSWORD ?? "codex",
  setupRequired: process.env.MOCK_SETUP === "1",
  books: generated > 0 ? generateBooks(generated) : undefined,
  readSample: readSampleFile,
})

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const contentType = req.headers["content-type"] ?? ""
  if (contentType.includes("multipart/form-data")) return readUpload(contentType, Buffer.concat(chunks))
  const raw = Buffer.concat(chunks).toString("utf8")
  if (!raw || !contentType.includes("json")) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function serialize(res: MockResponse): { headers: Record<string, string>; payload: Uint8Array | string } {
  const headers: Record<string, string> = { ...res.headers }
  if (res.json !== undefined) {
    headers["content-type"] = "application/json"
    return { headers, payload: JSON.stringify(res.json) }
  }
  return { headers, payload: res.body ?? "" }
}

const server = createServer(async (req, resp) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`)
  if (latency) await new Promise((r) => setTimeout(r, latency))
  const session = { authed: (req.headers.cookie ?? "").includes("codex_session=mock") }
  const result = api.handle({
    method: req.method ?? "GET",
    pathname: url.pathname,
    search: url.searchParams,
    body: await readBody(req),
    session,
  })
  if (result.delayMs) await new Promise((r) => setTimeout(r, result.delayMs))
  const { headers, payload } = serialize(result)
  resp.writeHead(result.status, headers)
  resp.end(payload)
  console.log(`${req.method} ${url.pathname}${url.search} -> ${result.status}`)
})

server.listen(port, "127.0.0.1", () => {
  console.log(`Codex mock API on http://127.0.0.1:${port}/api/v1  (password: ${process.env.MOCK_PASSWORD ?? "codex"})`)
})
