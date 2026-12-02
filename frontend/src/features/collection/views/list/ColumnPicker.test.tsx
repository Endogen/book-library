import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { ColumnPicker } from "./ColumnPicker"

async function open(columns: string[], cards = false) {
  const dispatch = vi.fn()
  const user = userEvent.setup()
  render(<ColumnPicker columns={columns} dispatch={dispatch} cards={cards} />)
  await user.click(screen.getByRole("button", { name: /Columns/ }))
  return { dispatch, user }
}

describe("ColumnPicker", () => {
  it("lists the shown columns in order and offers the rest", async () => {
    await open(["title", "authors"])
    const shown = screen.getByRole("region", { name: "Shown columns" })
    expect(shown.querySelectorAll("li")).toHaveLength(2)
    expect(shown.textContent).toMatch(/Title.*Authors/)
    expect(screen.getByRole("checkbox", { name: "Show Publisher" })).toBeInTheDocument()
    expect(screen.queryByRole("checkbox", { name: "Show Title" })).not.toBeInTheDocument()
  })

  it("dispatches show, hide and move", async () => {
    const { dispatch, user } = await open(["title", "authors", "rating"])
    await user.click(screen.getByRole("checkbox", { name: "Show Publisher" }))
    expect(dispatch).toHaveBeenLastCalledWith({ type: "toggle", key: "publisher" })
    await user.click(screen.getByRole("button", { name: "Hide Rating" }))
    expect(dispatch).toHaveBeenLastCalledWith({ type: "toggle", key: "rating" })
    await user.click(screen.getByRole("button", { name: "Move Authors up" }))
    expect(dispatch).toHaveBeenLastCalledWith({ type: "nudge", key: "authors", dir: -1 })
    await user.click(screen.getByRole("button", { name: "Reset" }))
    expect(dispatch).toHaveBeenLastCalledWith({ type: "reset" })
  })

  it("will not move the ends past themselves or hide the last column", async () => {
    await open(["title"])
    expect(screen.getByRole("button", { name: "Move Title up" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Move Title down" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Hide Title" })).toBeDisabled()
  })

  it("explains the card layout on phones", async () => {
    await open(["title"], true)
    expect(screen.getByText(/each book is a card/i)).toBeInTheDocument()
  })
})
