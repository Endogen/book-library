// `next dev` on :3300 proxied to a REAL backend (default http://127.0.0.1:8000).
//   (cd backend && uv run python ../scripts/run_dev.py)   then   npm run dev:live
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"

const cwd = fileURLToPath(new URL("..", import.meta.url))
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", process.env.WEB_PORT ?? "3300"], {
  cwd,
  stdio: "inherit",
  env: { ...process.env, BOOKLIB_BACKEND_URL: process.env.BOOKLIB_BACKEND_URL ?? "http://127.0.0.1:8000", NEXT_DIST_DIR: ".next-live" },
})
process.on("SIGINT", () => child.kill())
process.on("SIGTERM", () => child.kill())
child.on("exit", (code) => process.exit(code ?? 0))
