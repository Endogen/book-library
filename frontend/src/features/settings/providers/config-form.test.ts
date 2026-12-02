import { describe, expect, it } from "vitest"
import type { Provider } from "@/lib/api/schemas"
import { buildFields, buildUpdate, initialValues, isDirty, splitLabel, validate } from "./config-form"

const amazon: Provider = {
  key: "amazon",
  name: "Amazon",
  enabled: false,
  is_default: false,
  priority: 60,
  configured: false,
  capabilities: ["metadata", "price"],
  config_schema: [
    { field: "access_key", label: "Access key", secret: true, required: true },
    { field: "secret_key", label: "Secret key", secret: true, required: true },
    { field: "partner_tag", label: "Partner (associate) tag", secret: false, required: true },
    { field: "marketplace", label: "Marketplace, e.g. www.amazon.de (default www.amazon.com)", secret: false, required: false },
  ],
  has_secrets: { access_key: true, secret_key: false },
  config: { partner_tag: "mytag-21" },
}

describe("buildFields", () => {
  const fields = buildFields(amazon)
  it("follows the schema order and marks which secrets are already stored", () => {
    expect(fields.map((f) => f.field)).toEqual(["access_key", "secret_key", "partner_tag", "marketplace"])
    expect(fields.map((f) => f.saved)).toEqual([true, false, false, false])
  })
  it("never carries a secret value, only non-secret stored values", () => {
    expect(initialValues(fields)).toEqual({ access_key: "", secret_key: "", partner_tag: "mytag-21", marketplace: "" })
  })
})

describe("validate", () => {
  const fields = buildFields(amazon)
  it("requires fields that have neither a typed nor a stored value", () => {
    const errors = validate(fields, initialValues(fields), new Set())
    expect(Object.keys(errors)).toEqual(["secret_key"])
    expect(errors.secret_key).toMatch(/required/i)
  })
  it("a stored secret satisfies 'required' unless the user chose to clear it", () => {
    const values = { ...initialValues(fields), secret_key: "s3cret" }
    expect(validate(fields, values, new Set())).toEqual({})
    expect(Object.keys(validate(fields, values, new Set(["access_key"])))).toEqual(["access_key"])
  })
  it("treats whitespace-only text as empty", () => {
    const values = { ...initialValues(fields), secret_key: "x", partner_tag: "   " }
    expect(Object.keys(validate(fields, values, new Set()))).toEqual(["partner_tag"])
  })
})

describe("buildUpdate", () => {
  const fields = buildFields(amazon)
  it("is null when nothing changed", () => {
    expect(buildUpdate(fields, initialValues(fields), new Set())).toBeNull()
  })
  it("omits untouched secrets (blank means keep) and sends only what changed", () => {
    const values = { ...initialValues(fields), secret_key: "new-secret", marketplace: "www.amazon.de" }
    expect(buildUpdate(fields, values, new Set())).toEqual({ secret_key: "new-secret", marketplace: "www.amazon.de" })
  })
  it("clears a non-secret field with null when emptied", () => {
    const values = { ...initialValues(fields), partner_tag: "" }
    expect(buildUpdate(fields, values, new Set())).toEqual({ partner_tag: null })
  })
  it("clears a stored secret only when explicitly asked", () => {
    expect(buildUpdate(fields, initialValues(fields), new Set(["access_key"]))).toEqual({ access_key: null })
  })
  it("a newly typed secret wins over a pending clear", () => {
    const values = { ...initialValues(fields), access_key: "replacement" }
    expect(buildUpdate(fields, values, new Set(["access_key"]))).toEqual({ access_key: "replacement" })
  })
  it("trims typed values", () => {
    const values = { ...initialValues(fields), marketplace: "  www.amazon.fr " }
    expect(buildUpdate(fields, values, new Set())).toEqual({ marketplace: "www.amazon.fr" })
  })
})

describe("isDirty", () => {
  const fields = buildFields(amazon)
  it("tracks edits and pending clears", () => {
    expect(isDirty(fields, initialValues(fields), new Set())).toBe(false)
    expect(isDirty(fields, { ...initialValues(fields), marketplace: "x" }, new Set())).toBe(true)
    expect(isDirty(fields, initialValues(fields), new Set(["access_key"]))).toBe(true)
  })
})

describe("splitLabel", () => {
  it.each([
    ["Access key", "Access key", undefined],
    ["API key (optional, raises the quota)", "API key", "optional, raises the quota"],
    ["Country code for prices, e.g. DE (optional)", "Country code for prices", "e.g. DE · optional"],
    ["Marketplace, e.g. www.amazon.de (default www.amazon.com)", "Marketplace", "e.g. www.amazon.de · default www.amazon.com"],
  ])("%s", (label, title, hint) => {
    expect(splitLabel(label)).toEqual({ title, hint })
  })
})
