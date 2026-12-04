import { readdirSync, readFileSync } from "node:fs"
import { join, posix, sep } from "node:path"
import ts from "typescript"

/** One resolved import between two source files; `from` and `to` are paths relative to `src/` with forward slashes. */
export interface ImportEdge {
  from: string
  to: string
  spec: string
  /** `import "./x"`: pulled in for its effects only, which a tree-shaking bundler may not keep. */
  bare?: boolean
}

const SOURCE = /\.(ts|tsx)$/
const toPosix = (path: string) => path.split(sep).join("/")

function listSources(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return listSources(path, base)
    return SOURCE.test(entry.name) ? [toPosix(path.slice(base.length + 1))] : []
  })
}

interface Specifier {
  spec: string
  bare: boolean
}

function moduleSpecifiers(file: string, text: string): Specifier[] {
  const specs: Specifier[] = []
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specs.push({ spec: node.moduleSpecifier.text, bare: ts.isImportDeclaration(node) && !node.importClause })
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [arg] = node.arguments
      if (arg && ts.isStringLiteral(arg)) specs.push({ spec: arg.text, bare: false })
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true))
  return specs
}

function resolveSpec(from: string, spec: string, files: ReadonlySet<string>): string | null {
  let base: string
  if (spec.startsWith("@/")) base = spec.slice(2)
  else if (spec.startsWith(".")) base = posix.join(posix.dirname(from), spec)
  else return null
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((candidate) => files.has(candidate)) ?? null
}

/** Every import, re-export and `import()` between files under `srcDir` (packages, CSS and other non-source files are not edges). */
export function buildImportGraph(srcDir: string): ImportEdge[] {
  const files = new Set(listSources(srcDir))
  return [...files].flatMap((from) =>
    moduleSpecifiers(from, readFileSync(join(srcDir, ...from.split("/")), "utf8")).flatMap(({ spec, bare }) => {
      const to = resolveSpec(from, spec, files)
      return to ? [{ from, to, spec, bare }] : []
    }),
  )
}

export const featureOf = (file: string): string | null => (file.startsWith("features/") ? file.split("/")[1] : null)

/** The files a feature offers to the rest of the app: `index.ts` and the deliberate `server.ts` entry point. */
export const isPublicEntry = (file: string): boolean => /^features\/[^/]+\/(index|server)\.ts$/.test(file)

/** Imports of another feature's internals (everything except its public entry points). */
export function deepFeatureImports(edges: readonly ImportEdge[]): ImportEdge[] {
  return edges.filter((e) => {
    const target = featureOf(e.to)
    return target !== null && target !== featureOf(e.from) && !isPublicEntry(e.to)
  })
}

const FOUNDATION = /^(components|hooks|lib)\//

/** components/, hooks/ and lib/ importing a feature or the app: the dependency points the wrong way. */
export function upwardImports(edges: readonly ImportEdge[]): ImportEdge[] {
  return edges.filter((e) => FOUNDATION.test(e.from) && (e.to.startsWith("features/") || e.to.startsWith("app/")))
}

const unitOf = (file: string): string | null => {
  const [top, name] = file.split("/")
  return top === "features" || top === "components" ? `${top}/${name}` : null
}

/** The first cycle in a directed graph (as a path that closes on its first node), or null. */
function findCycle(next: ReadonlyMap<string, ReadonlySet<string>>): string[] | null {
  const state = new Map<string, "open" | "done">()
  const visit = (node: string, path: string[]): string[] | null => {
    if (state.get(node) === "open") return [...path.slice(path.indexOf(node)), node]
    if (state.get(node) === "done") return null
    state.set(node, "open")
    for (const to of next.get(node) ?? []) {
      const cycle = visit(to, [...path, node])
      if (cycle) return cycle
    }
    state.set(node, "done")
    return null
  }
  for (const node of next.keys()) {
    const cycle = visit(node, [])
    if (cycle) return cycle
  }
  return null
}

function adjacency(edges: readonly ImportEdge[], nodeOf: (file: string) => string | null): Map<string, Set<string>> {
  const next = new Map<string, Set<string>>()
  for (const e of edges) {
    const a = nodeOf(e.from)
    const b = nodeOf(e.to)
    if (a && b && a !== b) next.set(a, (next.get(a) ?? new Set()).add(b))
  }
  return next
}

/** A cycle among features and among components/* folders (as a path of units that closes on its first), or null. */
export function findUnitCycle(edges: readonly ImportEdge[]): string[] | null {
  return findCycle(adjacency(edges, unitOf))
}

/** A cycle among files (imports, re-exports, `import()` and type-only imports alike), as a path of files that closes on its first, or null. */
export function findFileCycle(edges: readonly ImportEdge[]): string[] | null {
  return findCycle(adjacency(edges, (file) => file))
}
