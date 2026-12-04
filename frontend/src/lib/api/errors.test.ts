import { describe, expect, it } from "vitest"
import { errorFromBody } from "./errors"

describe("errorFromBody", () => {
  it("names the field of a FastAPI validation error, and says 'body' when the whole body is wrong", () => {
    const err = errorFromBody(422, {
      detail: [
        { loc: ["body", "widgets", 0, "layout"], msg: "Field required" },
        { loc: ["body"], msg: "Field required" },
        { msg: "Invalid JSON" },
      ],
    })
    expect(err.code).toBe("validation_error")
    expect(err.message).toBe("widgets.0.layout: Field required; body: Field required; body: Invalid JSON")
  })
})
