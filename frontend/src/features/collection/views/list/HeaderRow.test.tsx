import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { HeaderRow } from "./HeaderRow"

const headers = [
  { id: "cover", label: "Cover", width: 72 },
  { id: "title", label: "Title", width: 280 },
  { id: "rating", label: "Rating", width: 130 },
  { id: "tags", label: "Tags", width: 220 },
]

function setup(sort: "title" | "-title" | "-added" = "-added") {
  const props = { onSort: vi.fn(), dispatch: vi.fn(), onPreview: vi.fn(), onToggleAll: vi.fn() }
  render(<HeaderRow headers={headers} sort={sort} pinned={2} selectState="none" {...props} />)
  return props
}

describe("HeaderRow", () => {
  it("marks the sorted column and sorts new columns in their natural direction", async () => {
    const props = setup("title")
    expect(screen.getByRole("columnheader", { name: /Title/ })).toHaveAttribute("aria-sort", "ascending")
    expect(screen.getByRole("columnheader", { name: /Rating/ })).toHaveAttribute("aria-sort", "none")
    expect(screen.getByRole("columnheader", { name: /Tags/ })).not.toHaveAttribute("aria-sort")

    await userEvent.click(screen.getByRole("button", { name: "Title" }))
    expect(props.onSort).toHaveBeenLastCalledWith("-title")
    await userEvent.click(screen.getByRole("button", { name: "Rating" }))
    expect(props.onSort).toHaveBeenLastCalledWith("-rating")
  })

  it("resizes with the arrow keys, ten pixels at a time and forty with Shift", () => {
    const props = setup()
    const handle = screen.getByRole("separator", { name: "Resize Title" })
    fireEvent.keyDown(handle, { key: "ArrowRight" })
    expect(props.dispatch).toHaveBeenLastCalledWith({ type: "resize", key: "title", width: 290 })
    fireEvent.keyDown(handle, { key: "ArrowLeft", shiftKey: true })
    expect(props.dispatch).toHaveBeenLastCalledWith({ type: "resize", key: "title", width: 240 })
  })

  it("does not offer to resize the cover", () => {
    setup()
    expect(screen.queryByRole("separator", { name: "Resize Cover" })).not.toBeInTheDocument()
  })

  it("reorders with Alt+arrows on a heading", () => {
    const props = setup()
    fireEvent.keyDown(screen.getByRole("button", { name: "Rating" }), { key: "ArrowLeft", altKey: true })
    expect(props.dispatch).toHaveBeenLastCalledWith({ type: "nudge", key: "rating", dir: -1 })
  })

  it("moves a column to where another heading receives the drop", () => {
    const props = setup()
    const from = screen.getByRole("columnheader", { name: /Tags/ })
    const onto = screen.getByRole("columnheader", { name: /Title/ })
    const data = new Map<string, string>()
    const dataTransfer = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? "", effectAllowed: "" }
    fireEvent.dragStart(from, { dataTransfer })
    fireEvent.dragOver(onto, { dataTransfer })
    fireEvent.drop(onto, { dataTransfer })
    expect(props.dispatch).toHaveBeenLastCalledWith({ type: "move", key: "tags", to: 1 })
  })

  it("selects everything from the checkbox heading", async () => {
    const props = setup()
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all loaded books" }))
    expect(props.onToggleAll).toHaveBeenCalled()
  })
})
