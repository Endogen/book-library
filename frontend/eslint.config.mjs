import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"
import boundariesPlugin from "./eslint-rules/module-boundaries.mjs"

/**
 * Module boundaries (docs/ARCHITECTURE.md, "Module boundaries") are one rule, `codex/module-boundaries`
 * (eslint-rules/module-boundaries.mjs). It resolves every import source (alias, relative, re-export, dynamic import())
 * before judging it, so the spelling of a path cannot dodge it. The exceptions list lives in that file.
 */
const OWN_SUSPENSE = "Use Suspense from @/components/suspense: it marks the boundary for <html data-hydrated>."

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
    // Every source file, whichever layer it sits in: the rule knows the layers from the file's place under src/.
    files: ["**/*.{ts,tsx,mts,mjs}"],
    plugins: { codex: boundariesPlugin },
    rules: { "codex/module-boundaries": "error" },
  },
  {
    // `<html data-hydrated>` must wait for every Suspense boundary; only the wrapper adds the marks it counts.
    files: ["src/**"],
    ignores: ["src/components/suspense.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "ImportDeclaration[source.value='react'] > ImportSpecifier[imported.name='Suspense']", message: OWN_SUSPENSE },
        { selector: "JSXMemberExpression[property.name='Suspense']", message: OWN_SUSPENSE },
      ],
    },
  },
  {
    // The bare "cn" package does not know the theme's shadow names; @/lib/utils configures it.
    files: ["src/**"],
    ignores: ["src/lib/utils.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "cn", message: "Import cn from @/lib/utils: it knows the theme's shadow names." }] }],
    },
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
