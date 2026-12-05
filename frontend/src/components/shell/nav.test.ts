import { describe, expect, it } from "vitest"
import { NAV_ITEMS, isActive } from "./nav"

const active = (pathname: string) => NAV_ITEMS.filter((item) => isActive(item, pathname)).map((item) => item.label)

describe("isActive", () => {
  it("marks exactly one entry per section", () => {
    expect(active("/")).toEqual(["Collection"])
    expect(active("/books/b01")).toEqual(["Collection"])
    expect(active("/wishlist")).toEqual(["Wishlist"])
    expect(active("/analytics/reading")).toEqual(["Analytics"])
    expect(active("/settings")).toEqual(["Settings"])
    expect(active("/add")).toEqual([])
  })

  it("does the same with the trailing slash of the static export (the Wishlist entry had no underline there)", () => {
    expect(active("/wishlist/")).toEqual(["Wishlist"])
    expect(active("/books/b01/")).toEqual(["Collection"])
    expect(active("/analytics/")).toEqual(["Analytics"])
  })
})
