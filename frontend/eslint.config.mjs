import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTs from "eslint-config-next/typescript"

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
    // Vendored shadcn primitives: keep upstream shape, only enforce correctness.
    files: ["src/components/ui/**", "src/hooks/use-mobile.ts"],
    rules: { complexity: "off", "react-hooks/set-state-in-effect": "off" },
  },
  {
    // Playwright fixtures take a callback named `use`; it is not React's `use` hook.
    files: ["e2e/**"],
    rules: { "react-hooks/rules-of-hooks": "off" },
  },
  globalIgnores([".next/**", ".next-e2e/**", ".next-live/**", ".next-views-*/**", "out/**", "build/**", "next-env.d.ts", "playwright-report/**", "test-results/**"]),
])

export default eslintConfig
