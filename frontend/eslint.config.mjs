import { readdirSync } from "node:fs"
import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

/**
 * Module boundaries (docs/ARCHITECTURE.md, "Module boundaries"). Layers, outermost first:
 *   app (routes, composition root) -> features/<name> -> components, hooks, lib
 * - A feature is used only through its public surface: `@/features/<name>` (index.ts), or a deliberate second entry point.
 *   Deep imports (`@/features/<name>/internal/path`) are for the feature itself.
 * - components/, hooks/ and lib/ never import a feature or the app.
 * Second entry points allowed outside a feature (one place, so the list cannot grow unnoticed):
 *   `@/features/<name>/server` for server-only code (generateMetadata, server components that fetch) that a client barrel must not carry;
 *   `@/features/<name>/<file>.css` for stylesheets a route imports so they stay route-scoped.
 * Relative imports that climb out of a feature and dynamic import() are not seen by this rule; src/architecture.test.ts checks the resolved import graph.
 */
const FEATURES = readdirSync(new URL("./src/features", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
const ENTRY_POINT_EXCEPTIONS = ["!@/features/*/server", "!@/features/*/*.css"]

const restrict = (...groups) => ({ "no-restricted-imports": ["error", { patterns: groups }] })
const APP_BOUNDARY = { group: ["@/app", "@/app/**"], message: "Routes compose features; nothing under src/ except src/app imports from src/app." }
const DEEP_IMPORT_MESSAGE = "Import a feature through its public surface (@/features/<name>), not its internals. A server-only or stylesheet entry point must be added to the exceptions in eslint.config.mjs."

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      complexity: ["error", 10],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": "error",
      "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true, argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // app/, demo/, test/ and the root files: features through their public surface only.
    files: ["**/*.{ts,tsx,mts,mjs}"],
    rules: restrict({ group: ["@/features/*/*", ...ENTRY_POINT_EXCEPTIONS], message: DEEP_IMPORT_MESSAGE }),
  },
  ...FEATURES.map((name) => ({
    // A feature may use its own internals freely, other features only through their public surface, and never the app.
    files: [`src/features/${name}/**`],
    rules: restrict({ group: ["@/features/*/*", `!@/features/${name}/**`, ...ENTRY_POINT_EXCEPTIONS], message: DEEP_IMPORT_MESSAGE }, APP_BOUNDARY),
  })),
  {
    // The layers below the features know nothing about them (relative paths included), nor about the app.
    files: ["src/components/**", "src/hooks/**", "src/lib/**"],
    rules: restrict(
      { group: ["@/features", "@/features/**", "**/features/**"], message: "components/, hooks/ and lib/ sit below the features: pass feature UI in as props or children (composed in src/app), or move the shared piece down here." },
      APP_BOUNDARY,
    ),
  },
  {
    // Vendored shadcn primitives: keep upstream shape, only enforce correctness.
    files: ["src/components/ui/**"],
    rules: { complexity: "off", "react-hooks/set-state-in-effect": "off" },
  },
  {
    // Playwright fixtures take a callback named `use`; it is not React's `use` hook.
    files: ["e2e/**"],
    rules: { "react-hooks/rules-of-hooks": "off" },
  },
  {
    // A fixed sleep hides a race instead of fixing it and flakes under load. Wait for a state: an auto-retrying expect,
    // expect.poll, or the helpers in e2e/support/settle.ts (animationsIdle, restingBox, nextFrames).
    files: ["e2e/**", "e2e-*/**"],
    rules: {
      "no-restricted-properties": ["error", { property: "waitForTimeout", message: "No fixed sleeps in e2e: wait for an observable state (expect, expect.poll, e2e/support/settle.ts)." }],
    },
  },
  globalIgnores([".next/**", ".next-*/**", "out/**", "build/**", "next-env.d.ts", "playwright-report/**", "test-results/**", "public/pdfjs/**", "public/ocr/**", "src/lib/api/generated/**"]),
])

export default eslintConfig
