import { dirname, isAbsolute, relative, resolve, sep } from "node:path"

/**
 * The module boundaries of docs/ARCHITECTURE.md as one lint rule. Layers, outermost first:
 *   app (routes, composition root) -> features/<name> -> components, hooks, lib
 * Every import source is resolved against the importing file first (the `@/` alias, `./x`, `../x` and `../../features/x` alike),
 * so a relative path that climbs out of a feature is judged exactly like the alias spelling. Static imports, re-exports,
 * dynamic `import("...")` and `require("...")` are all seen. A source that is not a string literal cannot be resolved and is skipped.
 *
 * - A feature is used only through its public surface: `features/<name>` (index.ts), or a deliberate second entry point.
 *   Deep imports are for the feature itself.
 * - components/, hooks/ and lib/ never import a feature or the app; features never import the app.
 * Second entry points allowed outside a feature (one place, so the list cannot grow unnoticed):
 *   `features/<name>/server` for server-only code (generateMetadata, server components that fetch) that a client barrel must not carry;
 *   `features/<name>/<file>.css` for stylesheets a route imports so they stay route-scoped.
 * src/architecture.test.ts checks the same boundaries on the resolved import graph (and cycles), as a second net.
 */

const SRC = resolve(import.meta.dirname, "..", "src")
const FOUNDATION = new Set(["components", "hooks", "lib"])

const messages = {
  deep: "Import a feature through its public surface (@/features/<name>), not its internals. A server-only or stylesheet entry point must be added to `isPublicEntry` in eslint-rules/module-boundaries.mjs.",
  foundationUpward: "components/, hooks/ and lib/ sit below the features and the app: pass feature UI in as props or children (composed in src/app), or move the shared piece down here.",
  app: "Routes compose features; nothing under src/ except src/app imports from src/app.",
}

/** Where a file under src/ sits: `{ layer, feature }` from its src-relative path ("features/add/a.tsx" -> features, add), or null outside src/. */
function locate(file) {
  const rel = relative(SRC, file)
  if (rel.startsWith("..") || isAbsolute(rel)) return null
  const [layer, name] = rel.split(sep)
  return { layer, feature: layer === "features" ? name : null, rest: rel.split(sep).slice(layer === "features" ? 2 : 1) }
}

/** The src-relative location an import source points at, or null for a package or anything outside src/. */
function resolveSource(importer, source) {
  const absolute = source.startsWith("@/") ? resolve(SRC, source.slice(2)) : source.startsWith(".") ? resolve(dirname(importer), source) : null
  return absolute && locate(absolute)
}

/** `features/<name>`, `features/<name>/server` and `features/<name>/<file>.css`: what a feature offers the rest of the code. */
function isPublicEntry(rest) {
  return rest.length === 0 || (rest.length === 1 && (rest[0] === "server" || rest[0].endsWith(".css")))
}

const inLayer = (place, layer) => place !== null && place.layer === layer
const isFoundation = (place) => place !== null && FOUNDATION.has(place.layer)

/** Importing the app: only the layers above may, and files outside src/ (tests, tooling). */
const importsApp = (from) => inLayer(from, "features") || isFoundation(from)

/** Importing a feature: through its public surface, unless the importer is part of that feature. */
function importsFeature(from, to) {
  if (isFoundation(from)) return "foundationUpward"
  const ownFeature = inLayer(from, "features") && from.feature === to.feature
  return ownFeature || isPublicEntry(to.rest) ? null : "deep"
}

/** The message id of the boundary an import crosses, or null. `from` is where the importing file sits (null outside src/), `to` where the import points. */
export function violation(from, to) {
  if (!to) return null
  if (to.layer === "app") return importsApp(from) ? "app" : null
  return to.layer === "features" ? importsFeature(from, to) : null
}

const stringValue = (node) => (node?.type === "Literal" && typeof node.value === "string" ? node.value : null)
const isRequire = (node) => node.callee.type === "Identifier" && node.callee.name === "require"

const rule = {
  meta: { type: "problem", schema: [], messages },
  create(context) {
    const importer = context.filename
    const from = locate(importer)
    const check = (node, source) => {
      const messageId = violation(from, resolveSource(importer, source))
      if (messageId) context.report({ node, messageId })
    }
    const checkSource = (node) => {
      const source = stringValue(node.source)
      if (source) check(node.source, source)
    }
    return {
      ImportDeclaration: checkSource,
      ExportNamedDeclaration: checkSource,
      ExportAllDeclaration: checkSource,
      ImportExpression: checkSource,
      CallExpression(node) {
        const source = isRequire(node) ? stringValue(node.arguments[0]) : null
        if (source) check(node.arguments[0], source)
      },
    }
  },
}

const plugin = { rules: { "module-boundaries": rule } }

export default plugin
