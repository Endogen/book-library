import { defineConfig } from "@hey-api/openapi-ts"

/**
 * zod schemas for every backend model (`components.schemas`), generated from the committed OpenAPI document
 * (`docs/openapi.json`, written by `scripts/export_openapi.py`). `npm run api:generate` refreshes both and
 * `npm run api:check` regenerates into a temp folder (`API_GEN_OUT`) and compares. The hand-kept schemas in
 * `src/lib/api/schemas` are checked against the output by `schemas/drift.test.ts`. Per-route request/response
 * wrappers are not needed, only the models.
 */
export default defineConfig({
  input: "../docs/openapi.json",
  output: { path: process.env.API_GEN_OUT ?? "src/lib/api/generated", clean: true },
  plugins: [{ name: "zod", requests: false, responses: false }],
})
