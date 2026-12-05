import { describe, expect, it } from "vitest"
import { routePath } from "./route-path"

describe("routePath", () => {
  it("drops the trailing slash the static export puts on every page", () => {
    expect(routePath("/wishlist/")).toBe("/wishlist")
    expect(routePath("/analytics/reading/")).toBe("/analytics/reading")
    expect(routePath("/books/b01/edit//")).toBe("/books/b01/edit")
  })
  it("leaves paths without one, and the root, alone", () => {
    expect(routePath("/wishlist")).toBe("/wishlist")
    expect(routePath("/")).toBe("/")
  })
})
