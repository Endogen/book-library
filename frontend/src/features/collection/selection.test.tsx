import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it } from "vitest"
import { SelectionProvider, useSelection, useSelectionStore } from "./selection"

const wrapper = ({ children }: { children: ReactNode }) => <SelectionProvider>{children}</SelectionProvider>

function setup() {
  return renderHook(
    () => {
      const store = useSelectionStore()
      return { api: useSelection(), store }
    },
    { wrapper },
  )
}

describe("useSelection", () => {
  it("re-renders consumers when the selection changes", () => {
    const { result } = setup()
    act(() => result.current.store.setOrder(["a", "b", "c"]))
    expect(result.current.api.count).toBe(0)
    act(() => result.current.api.toggle("a"))
    expect(result.current.api.isSelected("a")).toBe(true)
    expect(result.current.api.active).toBe(true)
  })

  it("supports shift-range, select all and clear", () => {
    const { result } = setup()
    act(() => result.current.store.setOrder(["a", "b", "c", "d"]))
    act(() => result.current.api.toggle("a"))
    act(() => result.current.api.toggle("c", { range: true }))
    expect(result.current.api.count).toBe(3)
    act(() => result.current.api.selectAll())
    expect(result.current.api.count).toBe(4)
    act(() => result.current.api.clear())
    expect(result.current.api.count).toBe(0)
    expect(result.current.api.active).toBe(false)
  })
})
