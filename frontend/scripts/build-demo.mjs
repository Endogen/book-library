// Builds the browser-only demo: a static export of the app whose `/api/v1/*` is answered inside the visitor's browser.
//   npm run build:demo                      -> .next-demo/, ready to publish below /book-library/
//   DEMO_BASE_PATH=/ npm run build:demo     -> for a host that serves the site at its root
// See docs/DEMO.md.
import { spawnSync } from "node:child_process"
import { cpSync, rmSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const cwd = fileURLToPath(new URL("..", import.meta.url))
const OUT = ".next-demo"
const given = process.env.DEMO_BASE_PATH ?? "/book-library"
const basePath = given === "/" ? "" : given.replace(/\/$/, "")

function run(args, env = {}) {
  const result = spawnSync(process.execPath, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

rmSync(`${cwd}${OUT}`, { recursive: true, force: true })
run(["scripts/prepare-ocr.mjs"])
run(["scripts/prepare-pdfjs.mjs"])
run(["node_modules/next/dist/bin/next", "build"], { NEXT_PUBLIC_DEMO: "1", NEXT_PUBLIC_BASE_PATH: basePath, NEXT_DIST_DIR: OUT })

// What the export does not contain: the worker that answers the API, the sample documents, and the marker that stops
// GitHub Pages' Jekyll from dropping the `_next` folder.
cpSync(`${cwd}demo/sw.js`, `${cwd}${OUT}/demo-sw.js`)
cpSync(`${cwd}fixtures/files`, `${cwd}${OUT}/demo-files`, { recursive: true })
writeFileSync(`${cwd}${OUT}/.nojekyll`, "")
console.log(`\nDemo built in ${OUT}/ (base path "${basePath || "/"}"). Try it: npm run serve:demo`)
// Next keeps an export's build files in `.next` (only the export goes to OUT), so the server build there is gone now.
console.log("Note: this replaced the server build in .next; run `npm run build` again before `next start`.")
