import { describe, expect, it } from "vitest"
import { categorical, categoricalPalette, diverging, divergingFor, normalise, sequential, sequentialFor } from "./chart-tokens"

describe("chart tokens", () => {
  it("cycles the 8 categorical colours, including negative indexes", () => {
    expect(categorical(0)).toBe("var(--chart-1)")
    expect(categorical(7)).toBe("var(--chart-8)")
    expect(categorical(8)).toBe("var(--chart-1)")
    expect(categorical(-1)).toBe("var(--chart-8)")
    expect(new Set(categoricalPalette(8)).size).toBe(8)
  })

  it("maps 0..1 onto the 7 sequential steps and clamps", () => {
    expect(sequential(0)).toBe("var(--seq-1)")
    expect(sequential(1)).toBe("var(--seq-7)")
    expect(sequential(2)).toBe("var(--seq-7)")
    expect(sequential(-3)).toBe("var(--seq-1)")
    expect(sequential(Number.NaN)).toBe("var(--seq-1)")
  })

  it("normalises, treating a flat domain as the middle", () => {
    expect(normalise(5, 0, 10)).toBe(0.5)
    expect(normalise(3, 3, 3)).toBe(0.5)
    expect(sequentialFor(10, 0, 10)).toBe("var(--seq-7)")
  })

  it("diverges symmetrically around the midpoint", () => {
    expect(diverging(0.5)).toBe("var(--div-4)")
    expect(divergingFor(0, 10)).toBe("var(--div-4)")
    expect(divergingFor(-10, 10)).toBe("var(--div-1)")
    expect(divergingFor(10, 10)).toBe("var(--div-7)")
    expect(divergingFor(5, 0)).toBe("var(--div-4)")
  })
})
