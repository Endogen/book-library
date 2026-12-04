import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { buildImportGraph, deepFeatureImports, findFileCycle, findUnitCycle, upwardImports, type ImportEdge } from "@/test/import-graph"

const edge = (from: string, to: string): ImportEdge => ({ from, to, spec: to })
const show = (edges: readonly ImportEdge[]) => edges.map((e) => `${e.from} -> ${e.to}`)

/** The module boundaries of docs/ARCHITECTURE.md, checked on the resolved import graph (relative paths and import() included). */
describe("module boundaries", () => {
  const graph = buildImportGraph(resolve(process.cwd(), "src"))

  it("no file reaches into another feature's internals; only its index.ts or server.ts", () => {
    expect(show(deepFeatureImports(graph))).toEqual([])
  })

  it("components/, hooks/ and lib/ import neither a feature nor the app", () => {
    expect(show(upwardImports(graph))).toEqual([])
  })

  it("features and components/* folders form no import cycle", () => {
    expect(findUnitCycle(graph)).toBeNull()
  })

  it("no source file imports itself through a chain of imports (type-only imports included)", () => {
    expect(findFileCycle(graph)).toBeNull()
  })

  // Barrels stay cheap because the bundler drops the re-exports nobody uses. That needs "sideEffects" in package.json, and it only
  // holds while no source module is imported just for what it does when loaded (CSS is the declared exception).
  it("declares sideEffects so unused barrel exports are dropped, and no source file is imported for its effects only", () => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")) as { sideEffects?: unknown }
    expect(pkg.sideEffects).toEqual(["**/*.css"])
    expect(show(graph.filter((e) => e.bare))).toEqual([])
  })

  it("sees the real graph (the checks above are not vacuous)", () => {
    expect(graph.length).toBeGreaterThan(500)
    expect(graph.some((e) => e.from.startsWith("app/") && e.to === "features/auth/index.ts")).toBe(true)
  })
})

describe("the boundary checks themselves", () => {
  it("flags a deep import of another feature, also through a relative path, but not the entry points or a feature's own files", () => {
    const edges = [
      edge("features/add/a.tsx", "features/auth/auth-ui.tsx"),
      edge("app/page.tsx", "features/book/book-detail.tsx"),
      edge("features/add/a.tsx", "features/auth/index.ts"),
      edge("app/page.tsx", "features/book/server.ts"),
      edge("features/add/a.tsx", "features/add/b.tsx"),
    ]
    expect(show(deepFeatureImports(edges))).toEqual(["features/add/a.tsx -> features/auth/auth-ui.tsx", "app/page.tsx -> features/book/book-detail.tsx"])
  })

  it("flags components, hooks and lib importing a feature or the app", () => {
    const edges = [edge("components/shell/a.tsx", "features/auth/index.ts"), edge("lib/b.ts", "app/layout.tsx"), edge("app/layout.tsx", "features/auth/index.ts"), edge("components/shell/a.tsx", "lib/b.ts")]
    expect(show(upwardImports(edges))).toEqual(["components/shell/a.tsx -> features/auth/index.ts", "lib/b.ts -> app/layout.tsx"])
  })

  it("finds a cycle between features, and ignores files inside one feature", () => {
    const cycle = [edge("features/settings/a.tsx", "features/data/index.ts"), edge("features/data/b.tsx", "features/settings/index.ts")]
    expect(findUnitCycle(cycle)).toEqual(["features/settings", "features/data", "features/settings"])
    expect(findUnitCycle([edge("features/data/a.tsx", "features/data/b.tsx"), edge("features/data/b.tsx", "features/data/a.tsx")])).toBeNull()
  })

  it("finds a cycle between files, type-only imports and re-exports included, and reports the path", () => {
    const loop = [edge("features/book-form/a.tsx", "features/book-form/b.ts"), edge("features/book-form/b.ts", "features/book-form/c.ts"), edge("features/book-form/c.ts", "features/book-form/a.tsx")]
    expect(findFileCycle(loop)).toEqual(["features/book-form/a.tsx", "features/book-form/b.ts", "features/book-form/c.ts", "features/book-form/a.tsx"])
    expect(findFileCycle([...loop.slice(0, 2), edge("features/book-form/c.ts", "lib/x.ts")])).toBeNull()
  })
})
