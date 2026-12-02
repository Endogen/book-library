import { describe, expect, it } from "vitest"
import { cardFields } from "./card-fields"

describe("cardFields", () => {
  it("skips what the card header already shows and keeps the owner's order", () => {
    expect(cardFields(["cover", "title", "authors", "rating", "page_count", "tags", "publisher"])).toEqual(["rating", "page_count", "tags"])
  })

  it("returns fewer when there are fewer, and none for a bare title list", () => {
    expect(cardFields(["title", "rarity"])).toEqual(["rarity"])
    expect(cardFields(["title"])).toEqual([])
  })

  it("honours a lower limit", () => {
    expect(cardFields(["title", "rating", "page_count"], 1)).toEqual(["rating"])
  })
})
