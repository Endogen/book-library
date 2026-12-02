import { describe, expect, it } from "vitest"
import { moveFocus } from "./roving"

// two shelves of different spine widths: centres in px
const rows = [
  [10, 40, 80, 120],
  [20, 70, 130],
]

describe("moveFocus", () => {
  it("walks reading order with left/right, wrapping across shelves", () => {
    expect(moveFocus("ArrowRight", { row: 0, col: 1 }, rows)).toEqual({ row: 0, col: 2 })
    expect(moveFocus("ArrowRight", { row: 0, col: 3 }, rows)).toEqual({ row: 1, col: 0 })
    expect(moveFocus("ArrowLeft", { row: 1, col: 0 }, rows)).toEqual({ row: 0, col: 3 })
  })

  it("stops at the first and last book", () => {
    expect(moveFocus("ArrowLeft", { row: 0, col: 0 }, rows)).toBeNull()
    expect(moveFocus("ArrowRight", { row: 1, col: 2 }, rows)).toBeNull()
  })

  it("moves up and down to the book nearest in x", () => {
    expect(moveFocus("ArrowDown", { row: 0, col: 2 }, rows)).toEqual({ row: 1, col: 1 })
    expect(moveFocus("ArrowDown", { row: 0, col: 3 }, rows)).toEqual({ row: 1, col: 2 })
    expect(moveFocus("ArrowUp", { row: 1, col: 0 }, rows)).toEqual({ row: 0, col: 0 })
    expect(moveFocus("ArrowUp", { row: 0, col: 0 }, rows)).toBeNull()
  })

  it("Home/End jump within a shelf, with ctrl across the whole library", () => {
    expect(moveFocus("Home", { row: 1, col: 2 }, rows)).toEqual({ row: 1, col: 0 })
    expect(moveFocus("End", { row: 0, col: 0 }, rows)).toEqual({ row: 0, col: 3 })
    expect(moveFocus("Home", { row: 1, col: 2 }, rows, true)).toEqual({ row: 0, col: 0 })
    expect(moveFocus("End", { row: 0, col: 0 }, rows, true)).toEqual({ row: 1, col: 2 })
  })

  it("PageDown jumps several shelves but clamps to the last one", () => {
    expect(moveFocus("PageDown", { row: 0, col: 0 }, rows)).toEqual({ row: 1, col: 0 })
  })

  it("ignores other keys and empty libraries", () => {
    expect(moveFocus("a", { row: 0, col: 0 }, rows)).toBeNull()
    expect(moveFocus("ArrowRight", { row: 0, col: 0 }, [])).toBeNull()
  })
})
