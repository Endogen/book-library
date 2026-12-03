// `npm run api:check`: regenerate the zod schemas from docs/openapi.json into a temp folder and fail (exit 1)
// when they differ from the committed `src/lib/api/generated`. Needs only Node: no backend, no Python.
// (That docs/openapi.json itself matches the backend is checked by backend/tests/test_openapi_export.py.)
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const committed = join(root, "src/lib/api/generated")
const scratch = mkdtempSync(join(tmpdir(), "codex-api-gen-"))

/** Contents by relative path, line endings normalised (a Windows checkout may have converted them). */
const snapshot = (dir) => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => {
  const file = join(e.parentPath, e.name)
  return [file.slice(dir.length), readFileSync(file, "utf8").replace(/\r\n/g, "\n")]
}))

try {
  const run = spawnSync(process.execPath, ["node_modules/@hey-api/openapi-ts/bin/run.js", "--silent"], {
    cwd: root,
    env: { ...process.env, API_GEN_OUT: scratch },
    stdio: "inherit",
  })
  if (run.status !== 0) throw new Error("openapi-ts failed")
  const [want, have] = [snapshot(scratch), snapshot(committed)]
  const stale = [...new Set([...Object.keys(want), ...Object.keys(have)])].filter((f) => want[f] !== have[f])
  if (stale.length) {
    console.error(`src/lib/api/generated is out of date (${stale.join(", ")}): run \`npm run api:generate\` and commit the result.`)
    process.exitCode = 1
  } else {
    console.log("api:check: generated schemas match docs/openapi.json")
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
