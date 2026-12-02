// Runs the mock API and `next dev` together, wired to each other.
//   npm run dev:mock            -> UI http://localhost:3100, mock API :8123
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"

const cwd = fileURLToPath(new URL("..", import.meta.url))

const MOCK_PORT = process.env.MOCK_PORT ?? "8123"
const WEB_PORT = process.env.WEB_PORT ?? "3100"
const children = [
  spawn(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "mock-server/server.ts"], {
    cwd,
    stdio: "inherit",
    env: { ...process.env, PORT: MOCK_PORT },
  }),
  spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", WEB_PORT], {
    cwd,
    stdio: "inherit",
    env: { ...process.env, BOOKLIB_BACKEND_URL: `http://127.0.0.1:${MOCK_PORT}` },
  }),
]
const stop = () => children.forEach((c) => c.kill())
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
children.forEach((c) => c.on("exit", stop))
