import { resolve } from "node:path"
import { ESLint } from "eslint"
import { beforeAll, describe, expect, it } from "vitest"

/** The `no-restricted-imports` boundary rules of eslint.config.mjs, run against code snippets so they cannot rot silently. */
describe("ESLint module boundary rules", () => {
  let eslint: ESLint
  beforeAll(() => {
    eslint = new ESLint({ cwd: process.cwd() })
  }, 30_000)

  async function restricted(file: string, code: string): Promise<boolean> {
    const [result] = await eslint.lintText(code, { filePath: resolve(process.cwd(), file) })
    return result.messages.some((m) => m.ruleId === "no-restricted-imports")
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
