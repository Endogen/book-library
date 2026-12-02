import { describe, expect, it } from "vitest"
import { addChips, splitChips, suggest } from "./chips"

describe("chips", () => {
  it("splits on commas, semicolons and newlines", () => {
    expect(splitChips("Fantasy,  Science  fiction ;Classics\n  ")).toEqual(["Fantasy", "Science fiction", "Classics"])
  })
  it("adds without duplicates, case-insensitively", () => {
    expect(addChips(["Fantasy"], "fantasy, Horror")).toEqual(["Fantasy", "Horror"])
  })
  it("suggests prefix matches first, hides chosen ones and offers to create", () => {
    const options = [{ value: "Science fiction", count: 5 }, { value: "Fiction", count: 9 }, { value: "Sci-fi classics", count: 1 }, { value: "Fantasy", count: 3 }]
    expect(suggest(options, ["Fantasy"], "sci").map((s) => s.value)).toEqual(["Science fiction", "Sci-fi classics", "sci"])
    expect(suggest(options, [], "fic").map((s) => s.value)).toEqual(["Fiction", "Science fiction", "fic"])
    expect(suggest(options, [], "Fiction").some((s) => s.create)).toBe(false)
    expect(suggest(options, [], "").map((s) => s.value)).toHaveLength(4)
  })
})
