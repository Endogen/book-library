import { describe, expect, it } from "vitest"
import type { Insight } from "@/lib/api/schemas/analytics"
import { kindLabel, kindsOf, narrowByKind } from "./insights"

const insight = (id: string, kind: string, priority: number): Insight => ({ id, kind, title: id, text: "", severity: "info", priority })

const feed = [insight("a", "reading", 40), insight("b", "spend", 90), insight("c", "reading", 60), insight("d", "author", 60)]

describe("kindsOf", () => {
  it("orders kinds by their best finding, then by name", () => {
    expect(kindsOf(feed)).toEqual(["spend", "author", "reading"])
  })
})

describe("narrowByKind", () => {
  it("filters, and ignores a missing or unknown kind", () => {
    expect(narrowByKind(feed, "reading").map((i) => i.id)).toEqual(["a", "c"])
    expect(narrowByKind(feed, null)).toHaveLength(4)
    expect(narrowByKind(feed, "gone")).toHaveLength(4)
  })
})

describe("kindLabel", () => {
  it("humanizes", () => {
    expect(kindLabel("reading")).toBe("Reading")
    expect(kindLabel("")).toBe("Other")
  })
})
