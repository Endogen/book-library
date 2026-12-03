import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { useElementBox } from "./use-element-box"

function View({ loading }: { loading: boolean }) {
  const { ref, box } = useElementBox()
  if (loading) return <p>skeleton</p>
  return <div ref={ref}>{box ? "measured" : "waiting"}</div>
}

describe("useElementBox", () => {
  it("measures an element that is attached after the first render (a view that starts out showing a skeleton)", () => {
    const { rerender } = render(<View loading />)
    expect(screen.getByText("skeleton")).toBeTruthy()
    rerender(<View loading={false} />)
    expect(screen.getByText("measured")).toBeTruthy()
  })
})
