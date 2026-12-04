import { act, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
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

  describe("when the page moves under it", () => {
    afterEach(() => vi.restoreAllMocks())

    function stubLayout(layout: { top: number; width: number }) {
      const callbacks = new Set<() => void>()
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(private readonly cb: () => void) {}
          observe() {
            callbacks.add(this.cb)
          }
          disconnect() {
            callbacks.delete(this.cb)
          }
        },
      )
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => layout.width)
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ top: layout.top }) as DOMRect)
      return (next: Partial<typeof layout>) =>
        act(() => {
          Object.assign(layout, next)
          callbacks.forEach((cb) => cb())
        })
    }

    function Probe({ seen }: { seen: unknown[] }) {
      const { ref, box } = useElementBox()
      seen.push(box)
      return <div ref={ref}>{box ? `${box.width}x${box.top}` : "waiting"}</div>
    }

    it("reports the new offset, and keeps the same box object while nothing moved", () => {
      const seen: unknown[] = []
      const change = stubLayout({ top: 334, width: 380 })
      render(<Probe seen={seen} />)
      expect(screen.getByText("380x334")).toBeTruthy()
      const settled = seen[seen.length - 1]
      change({ top: 335 }) // under the 2px tolerance: no new box
      expect(seen[seen.length - 1]).toBe(settled)
      change({ top: 286 })
      expect(screen.getByText("380x286")).toBeTruthy()
    })
  })
})
