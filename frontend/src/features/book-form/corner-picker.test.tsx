import { fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { describe, expect, it } from "vitest"
import { CornerPicker, moveCorner, nudge } from "./corner-picker"
import { DEFAULT_QUAD, type Quad } from "./perspective"

function Harness({ start = DEFAULT_QUAD }: { start?: Quad }) {
  const [quad, setQuad] = useState<Quad>(start)
  return (
    <>
      <CornerPicker src="blob:photo" quad={quad} onChange={setQuad} />
      <output data-testid="quad">{JSON.stringify(quad)}</output>
    </>
  )
}

const quadOf = () => JSON.parse(screen.getByTestId("quad").textContent ?? "[]") as Quad

describe("moving corners", () => {
  it("keeps every corner on the photo", () => {
    expect(moveCorner(DEFAULT_QUAD, 0, { x: -0.3, y: 1.4 })[0]).toEqual({ x: 0, y: 1 })
  })

  it("moves a corner a little with an arrow key and further with Shift", () => {
    expect(nudge(DEFAULT_QUAD, 1, "ArrowLeft", false)?.[1].x).toBeCloseTo(DEFAULT_QUAD[1].x - 0.005)
    expect(nudge(DEFAULT_QUAD, 1, "ArrowDown", true)?.[1].y).toBeCloseTo(DEFAULT_QUAD[1].y + 0.05)
    expect(nudge(DEFAULT_QUAD, 1, "Enter", false)).toBeNull()
  })
})

describe("the corner picker", () => {
  it("names each handle and moves a focused one with the keyboard", () => {
    render(<Harness />)
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))
    expect(names).toEqual(["Top-left corner", "Top-right corner", "Bottom-right corner", "Bottom-left corner"])
    fireEvent.keyDown(screen.getByRole("button", { name: "Bottom-left corner" }), { key: "ArrowUp", shiftKey: true })
    expect(quadOf()[3].y).toBeCloseTo(DEFAULT_QUAD[3].y - 0.05)
  })

  it("says so when the corners cross", () => {
    const crossed: Quad = [DEFAULT_QUAD[1], DEFAULT_QUAD[0], DEFAULT_QUAD[2], DEFAULT_QUAD[3]]
    render(<Harness start={crossed} />)
    expect(screen.getByRole("alert").textContent).toMatch(/corners cross/)
  })
})
