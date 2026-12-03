import { describe, expect, it } from "vitest"
import { bookPageTitle, type TitleLookup } from "./page-title"

const found = (title: string): TitleLookup => ({ status: "found", title })

describe("bookPageTitle", () => {
  it("names the book on its detail page (the site template adds the suffix)", () => {
    expect(bookPageTitle("detail", found("Dune"))).toBe("Dune")
  })

  it("says what you are doing on the edit and reader pages", () => {
    expect(bookPageTitle("edit", found("Dune"))).toBe("Edit Dune")
    expect(bookPageTitle("read", found("Dune"))).toBe("Reading Dune")
  })

  it("trims the title and falls back to the generic name for a blank one", () => {
    expect(bookPageTitle("detail", found("  Dune  "))).toBe("Dune")
    expect(bookPageTitle("detail", found("   "))).toBe("Book")
  })

  it("gives a missing book the not-found title on every page", () => {
    for (const kind of ["detail", "edit", "read"] as const) expect(bookPageTitle(kind, { status: "missing" })).toBe("Book not found")
  })

  it("keeps the generic title when the book could not be looked up", () => {
    expect(bookPageTitle("detail", { status: "unknown" })).toBe("Book")
    expect(bookPageTitle("edit", { status: "unknown" })).toBe("Edit book")
    expect(bookPageTitle("read", { status: "unknown" })).toBe("Reading")
  })
})
