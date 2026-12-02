import { describe, expect, it } from "vitest"
import { bookSummarySchema } from "@/lib/api/schemas"
import { csvCell, toCsv } from "./csv"

const book = (over: Record<string, unknown>) => bookSummarySchema.parse({ id: "x", title: "T", ...over })

describe("csvCell", () => {
  it("quotes values containing separators, quotes or newlines", () => {
    expect(csvCell("plain")).toBe("plain")
    expect(csvCell("a,b")).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell("two\nlines")).toBe('"two\nlines"')
  })

  it("defuses spreadsheet formulas but leaves numbers alone", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)")
    expect(csvCell("@cmd")).toBe("'@cmd")
    expect(csvCell("-12.5")).toBe("-12.5")
    expect(csvCell("-dash")).toBe("'-dash")
  })
})

describe("toCsv", () => {
  it("writes a header of labels and one line per book in column order", () => {
    const rows = [book({ id: "1", title: "Dune, Part One", authors: ["Frank Herbert"], page_count: 412 }), book({ id: "2", title: "Emma" })]
    const csv = toCsv(["title", "authors", "page_count"], rows)
    expect(csv.split("\r\n")).toEqual(["Title,Authors,Pages", '"Dune, Part One",Frank Herbert,412', "Emma,,"])
  })

  it("skips the cover column, which has no text", () => {
    expect(toCsv(["cover", "title"], [book({ title: "Emma" })])).toBe("Title\r\nEmma")
  })
})
