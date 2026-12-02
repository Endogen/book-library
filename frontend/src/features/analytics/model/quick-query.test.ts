import { describe, expect, it } from "vitest"
import type { AnalyticsCatalog } from "@/lib/api/schemas/analytics"
import { parseExplorer } from "./explorer-state"
import { fromText } from "./quick-query"

const catalog = {
  measures: [{ key: "books", label: "Books" }, { key: "pages", label: "Pages" }],
  dimensions: [{ key: "published_decade", label: "Published decade", natural_order: true }, { key: "added_at", label: "Added" }],
} as unknown as AnalyticsCatalog

describe("fromText", () => {
  it("titles the question and links to an explorer URL that round-trips", () => {
    const hit = fromText("analytics: pages by decade", catalog)
    expect(hit?.title).toBe("Pages by Published decade")
    expect(hit?.href).toMatch(/^\/analytics\/explore\?/)
    const state = parseExplorer(new URLSearchParams(hit?.href.split("?")[1]))
    expect(state.measures).toEqual(["pages"])
    expect(state.group).toEqual(["published_decade"])
  })

  it("reports the range preset", () => {
    expect(fromText("books per month last 12 months", catalog)?.range).toBe("last_12m")
    expect(fromText("pages by decade", catalog)?.range).toBeNull()
  })

  it("ignores text that is not a question", () => {
    expect(fromText("the left hand of darkness", catalog)).toBeNull()
  })
})
