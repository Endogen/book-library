// Serves the built demo (.next-demo/) the way GitHub Pages does: below the base path, `dir/` -> `dir/index.html`,
// 404.html for anything else. For trying the export locally and for the demo's e2e tests.
//   npm run serve:demo                       -> http://localhost:4173/book-library/
import { createServer } from "node:http"
import { existsSync, readFileSync, statSync } from "node:fs"
import { extname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../.next-demo", import.meta.url))
const port = Number(process.env.PORT ?? 4173)
const basePath = (process.env.DEMO_BASE_PATH ?? "/book-library").replace(/\/$/, "")

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".pdf": "application/pdf",
  ".epub": "application/epub+zip",
  ".md": "text/markdown; charset=utf-8",
  ".gz": "application/gzip",
}

/**
 * Next asks for a page's payload files as `__next.books.$d$id.__PAGE__.txt`; an export built on Windows writes them as
 * `__next.books/$d$id/__PAGE__.txt`. Serve either layout so the export can be tried on any machine.
 */
function nestedPayload(target) {
  const name = target.slice(Math.max(target.lastIndexOf("/"), target.lastIndexOf("\\")) + 1)
  if (!name.startsWith("__next.") || !name.endsWith(".txt")) return null
  const [first, ...rest] = name.slice("__next.".length, -".txt".length).split(".")
  return rest.length === 0 ? null : join(target.slice(0, target.length - name.length), `__next.${first}`, `${rest.join("/")}.txt`)
}

function resolve(pathname) {
  if (!pathname.startsWith(`${basePath}/`) && pathname !== basePath) return null
  const relative = normalize(decodeURIComponent(pathname.slice(basePath.length))).replace(/^[\\/]+/, "")
  const target = join(root, relative)
  if (!target.startsWith(root)) return null
  if (existsSync(target) && statSync(target).isFile()) return target
  const nested = nestedPayload(target)
  if (nested && existsSync(nested)) return nested
  const index = join(target, "index.html")
  return existsSync(index) ? index : null
}

createServer((req, res) => {
  const { pathname } = new URL(req.url ?? "/", "http://localhost")
  // Not what Pages does (the site is only below the base path there); a convenience for opening the bare address.
  if (pathname === "/") {
    res.writeHead(302, { location: `${basePath}/` })
    return res.end()
  }
  const hit = resolve(pathname)
  const file = hit ?? join(root, "404.html")
  res.writeHead(hit ? 200 : 404, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" })
  res.end(readFileSync(file))
}).listen(port, () => console.log(`Demo on http://localhost:${port}${basePath}/`))
