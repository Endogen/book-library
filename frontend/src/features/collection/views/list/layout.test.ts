import { describe, expect, it } from "vitest"
import { SELECT_WIDTH, pinnedLefts } from "./layout"

const cover = { width: 72, fixed: true }
const title = { width: 280, fixed: false }
const authors = { width: 200, fixed: false }

describe("pinnedLefts", () => {
  it("pins the cover together with the title when they fit", () => {
    expect(pinnedLefts([cover, title, authors], 800)).toEqual([SELECT_WIDTH, SELECT_WIDTH + 72])
  })

  it("pins only the first column when more would crowd the screen", () => {
    expect(pinnedLefts([cover, title, authors], 500)).toEqual([SELECT_WIDTH])
  })

  it("pins just the first column when it is already a text column", () => {
    expect(pinnedLefts([title, authors], 1200)).toEqual([SELECT_WIDTH])
  })

  it("pins nothing for an empty table", () => {
    expect(pinnedLefts([], 800)).toEqual([])
  })
})
