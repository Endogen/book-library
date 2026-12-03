import { describe, expect, it } from "vitest"
import { ApiError } from "@/lib/api/errors"
import { describeQueryError } from "./query-error"

describe("describeQueryError", () => {
  it("tells a visitor that a chart built from the owner's private data is the owner's to see, and that retrying will not help", () => {
    const problem = describeQueryError(new ApiError(403, "owner_only", "Log in to see this."))
    expect(problem.title).toBe("Only the owner sees this")
    expect(problem.hint).toContain("Log in")
    expect(problem.retryable).toBe(false)
  })

  it("keeps the other wordings", () => {
    expect(describeQueryError(new ApiError(504, "query_timeout", "slow")).title).toBe("This took too long")
    expect(describeQueryError(new ApiError(422, "invalid_query", "bad")).retryable).toBe(false)
    expect(describeQueryError(new Error("offline")).retryable).toBe(true)
  })
})
