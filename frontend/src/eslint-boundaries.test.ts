import { resolve } from "node:path"
import { ESLint } from "eslint"
import { beforeAll, describe, expect, it } from "vitest"

/** The `codex/module-boundaries` rule of eslint.config.mjs, run against code snippets so it cannot rot silently. */
describe("ESLint module boundary rules", () => {
  let eslint: ESLint
  beforeAll(() => {
    eslint = new ESLint({ cwd: process.cwd() })
  }, 30_000)

  async function restricted(file: string, code: string): Promise<boolean> {
    const [result] = await eslint.lintText(code, { filePath: resolve(process.cwd(), file) })
    return result.messages.some((m) => m.ruleId === "codex/module-boundaries")
  }

  it.each([
    ["a route reaching into a feature", "src/app/page.tsx", 'import { useAuthUi } from "@/features/auth/auth-ui"'],
    ["a feature reaching into another feature", "src/features/add/a.tsx", 'import { useAuthUi } from "@/features/auth/auth-ui"'],
    ["a feature reaching into another feature's lib folder", "src/features/add/a.tsx", 'import { x } from "@/features/book/lib/page-title"'],
    ["a feature re-exporting another feature's internals", "src/features/add/a.tsx", 'export { useAuthUi } from "@/features/auth/auth-ui"'],
    ["components importing a feature", "src/components/shell/a.tsx", 'import { AuthMenu } from "@/features/auth"'],
    ["components importing a feature's server entry", "src/components/shell/a.tsx", 'import { bookMetadata } from "@/features/book/server"'],
    ["components importing a feature by relative path", "src/components/shell/a.tsx", 'import { AuthMenu } from "../../features/auth"'],
    ["lib importing a feature", "src/lib/a.ts", 'import { AuthMenu } from "@/features/auth"'],
    ["hooks importing a feature", "src/hooks/a.ts", 'import { AuthMenu } from "@/features/auth"'],
    ["lib importing the app", "src/lib/a.ts", 'import { Providers } from "@/app/providers"'],
    ["a feature importing the app", "src/features/add/a.tsx", 'import { Providers } from "@/app/providers"'],
    ["a feature climbing out into another feature's internals", "src/features/add/barcode/a.tsx", 'import { x } from "../../auth/auth-ui"'],
    ["a feature climbing out of a subfolder to another feature's internals", "src/features/add/barcode/a.tsx", 'import { x } from "../../../features/auth/lib/x"'],
    ["a feature climbing out into the app", "src/features/add/a.tsx", 'import { Providers } from "../../app/providers"'],
    ["a route reaching into a feature's internals by relative path", "src/app/books/page.tsx", 'import { x } from "../../features/auth/auth-ui"'],
    ["lib climbing out into the app by relative path", "src/lib/api/a.ts", 'import { Providers } from "../../app/providers"'],
    ["hooks climbing out into a feature by relative path", "src/hooks/a.ts", 'import { AuthMenu } from "../features/auth"'],
    ["a root-level file reaching into a feature's internals by relative path", "src/proxy.ts", 'import { x } from "./features/auth/auth-ui"'],
    ["a test outside src reaching into a feature's internals by relative path", "e2e/a.spec.ts", 'import { x } from "../src/features/auth/auth-ui"'],
    ["a route importing a feature's internals dynamically", "src/app/page.tsx", 'const load = () => import("@/features/auth/auth-ui")'],
    ["a feature importing another feature's internals dynamically", "src/features/add/a.tsx", 'const load = () => import("../auth/auth-ui")'],
    ["a feature importing the app dynamically", "src/features/add/a.tsx", 'const load = () => import("@/app/providers")'],
    ["lib importing a feature dynamically", "src/lib/a.ts", 'export const load = () => import("@/features/auth")'],
    ["a feature requiring another feature's internals", "src/features/add/a.ts", 'const x = require("@/features/auth/auth-ui")'],
    ["a feature re-exporting everything from another feature's internals", "src/features/add/a.ts", 'export * from "../auth/auth-ui"'],
  ])("forbids %s", async (_name, file, code) => {
    expect(await restricted(file, code)).toBe(true)
  })

  it.each([
    ["a route using a feature's public surface", "src/app/page.tsx", 'import { AuthMenu } from "@/features/auth"'],
    ["a route using a feature's server entry point", "src/app/page.tsx", 'import { bookMetadata } from "@/features/book/server"'],
    ["a route importing a feature's stylesheet", "src/app/analytics/layout.tsx", 'import "@/features/analytics/analytics.css"'],
    ["a feature using another feature's public surface", "src/features/add/a.tsx", 'import { useAuthUi } from "@/features/auth"'],
    ["a feature using its own internals by alias", "src/features/add/a.tsx", 'import { x } from "@/features/add/barcode/candidates"'],
    ["a feature using its own internals by relative path", "src/features/add/a.tsx", 'import { x } from "./barcode/candidates"'],
    ["components using lib and other components", "src/components/shell/a.tsx", 'import { cn } from "@/lib/utils"\nimport { Button } from "@/components/ui/button"'],
  ])("allows %s", async (_name, file, code) => {
    expect(await restricted(file, code)).toBe(false)
  })
}, 60_000)
