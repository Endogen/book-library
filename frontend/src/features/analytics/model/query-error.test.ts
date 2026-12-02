import { describe, expect, it } from "vitest"
import { ApiError } from "@/lib/api/errors"
import { describeQueryError } from "./query-error"

describe("describeQueryError", () => {
  it("explains timeouts and allows retry", () => {
    const p = describeQueryError(new ApiError(504, "query_timeout", "slow"))
    expect(p.title).toMatch(/too long/)
    expect(p.retryable).toBe(true)
  })
  it("passes the engine's suggestion through for invalid queries", () => {
    const p = describeQueryError(new ApiError(422, "invalid_query", "Unknown dimension 'authr'", { suggestion: "author" }))
    expect(p.hint).toContain("Unknown dimension")
    expect(p.hint).toContain("Try: author")
    expect(p.retryable).toBe(false)
  })
  it("treats non-API errors as network problems", () => expect(describeQueryError(new TypeError("fetch failed")).retryable).toBe(true))
})
