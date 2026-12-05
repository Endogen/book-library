/*
 * Codex demo service worker. The demo has no server: this worker catches every `<base>/api/v1/*` request and asks
 * the page that made it (which hosts the mock API, see src/demo/mock-host.ts) for the answer. Nothing else is cached
 * or touched, and nothing leaves the browser. Plain JavaScript on purpose: it is copied next to the export as is.
 * It also answers the installed app's share target (public/share-target.js, beside it in the export): a picture shared
 * from another app opens the chooser, as in the server build. The export's pages are folders, so it lands on `add/shared/`.
 */
self.codexPagesEndInSlash = true
importScripts("share-target.js")

const API = `${new URL(self.registration.scope).pathname}api/v1/`
const TIMEOUT_MS = 15000

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))
// A hard reload (shift+reload) loads the page without a controller; the page asks to be taken over again.
self.addEventListener("message", (event) => {
  if (event.data === "claim") event.waitUntil(self.clients.claim())
})

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url)
  if (url.origin === self.location.origin && url.pathname.startsWith(API)) event.respondWith(answer(event.request, url, event.clientId))
})

/** The tab that asked, or (for requests made by a worker, such as the PDF reader's) the one the visitor is looking at. */
async function pageFor(clientId) {
  const asker = clientId ? await self.clients.get(clientId) : undefined
  if (asker && asker.type === "window") return asker
  const pages = await self.clients.matchAll({ type: "window" })
  return pages.find((page) => page.visibilityState === "visible") ?? pages[0]
}

const problem = (status, message) =>
  new Response(JSON.stringify({ error: { code: "demo_unavailable", message } }), { status, headers: { "content-type": "application/json" } })

async function answer(request, url, clientId) {
  const page = await pageFor(clientId)
  if (!page) return problem(503, "The demo page is not open any more.")
  const contentType = request.headers.get("content-type") ?? ""
  const isJson = contentType.includes("json")
  const body = isJson ? await request.text() : ""
  // Imports are multipart uploads: the page reads them (fixtures/transfer.ts `readUpload`).
  const upload = contentType.includes("multipart/form-data") ? await request.arrayBuffer() : null

  const channel = new MessageChannel()
  const reply = new Promise((resolve) => {
    channel.port1.onmessage = (message) => resolve(message.data)
    setTimeout(() => resolve(null), TIMEOUT_MS)
  })
  page.postMessage(
    { type: "codex-demo-request", method: request.method, pathname: url.pathname, search: url.search, body, contentType, upload },
    upload ? [channel.port2, upload] : [channel.port2],
  )

  const res = await reply
  if (!res) return problem(504, "The demo did not answer in time. Reload the page.")
  const headers = new Headers(res.headers)
  headers.delete("set-cookie") // the demo keeps its session in the page
  return new Response(res.body && res.status !== 204 ? res.body : null, { status: res.status, headers })
}
