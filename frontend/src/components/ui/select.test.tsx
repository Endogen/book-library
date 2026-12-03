import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { chooseOption } from "@/test/select"
import { Select, type SelectEntry } from "./select"

const FORMATS: SelectEntry[] = [
  { value: "", label: "Not set" },
  { value: "hardcover", label: "Hardcover" },
  { value: "paperback", label: "Paperback" },
  { value: "ebook", label: "E-book", disabled: true },
  { value: "other", label: "Other" },
]

function Harness({ onChange = () => undefined, initial = "paperback", ...rest }: { onChange?: (v: string) => void; initial?: string } & Partial<React.ComponentProps<typeof Select>>) {
  const [value, setValue] = useState(initial)
  return (
    <form>
      <label htmlFor="fmt">Binding</label>
      <Select id="fmt" name="binding" value={value} onValueChange={(v) => (setValue(v), onChange(v))} options={FORMATS} {...rest} />
    </form>
  )
}

describe("Select", () => {
  it("is a combobox named by its label, showing the chosen option's text", () => {
    render(<Harness />)
    expect(screen.getByRole("combobox", { name: "Binding" }).textContent).toBe("Paperback")
    expect(document.querySelectorAll("#fmt")).toHaveLength(1)
  })

  it("opens a listbox of options with a check on the selected one only", async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole("combobox", { name: "Binding" }))
    const options = within(await screen.findByRole("listbox")).getAllByRole("option")
    expect(options.map((o) => o.textContent)).toEqual(["Not set", "Hardcover", "Paperback", "E-book", "Other"])
    expect(options.filter((o) => o.getAttribute("aria-selected") === "true").map((o) => o.textContent)).toEqual(["Paperback"])
    expect(options[2].querySelector("svg")).not.toBeNull()
    expect(options[1].querySelector("svg")).toBeNull()
  })

  it("reports the picked value (the empty string included) and closes", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    await chooseOption(user, "Binding", "Hardcover")
    expect(onChange).toHaveBeenLastCalledWith("hardcover")
    expect(screen.queryByRole("listbox")).toBeNull()
    expect(screen.getByRole("combobox", { name: "Binding" })).toHaveTextContent("Hardcover")
    await chooseOption(user, "Binding", "Not set")
    expect(onChange).toHaveBeenLastCalledWith("")
  })

  it("does not offer disabled options", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    await user.click(screen.getByRole("combobox", { name: "Binding" }))
    await user.click(within(await screen.findByRole("listbox")).getByRole("option", { name: "E-book" }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it("is driven from the keyboard: arrows, Home, End, Enter, Escape and typeahead", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    screen.getByRole("combobox", { name: "Binding" }).focus()
    await user.keyboard("{ArrowDown}")
    const listbox = await screen.findByRole("listbox")
    await user.keyboard("{End}")
    expect(within(listbox).getByRole("option", { name: "Other" })).toHaveFocus()
    await user.keyboard("{Home}")
    expect(within(listbox).getByRole("option", { name: "Not set" })).toHaveFocus()
    await user.keyboard("{ArrowDown}{Enter}")
    expect(onChange).toHaveBeenLastCalledWith("hardcover")
    expect(screen.queryByRole("listbox")).toBeNull()
    expect(screen.getByRole("combobox", { name: "Binding" })).toHaveFocus()

    await user.keyboard("{ArrowDown}")
    await screen.findByRole("listbox")
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("listbox")).toBeNull()
    expect(onChange).toHaveBeenCalledTimes(1)

    await user.keyboard("{ArrowDown}")
    await screen.findByRole("listbox")
    await user.keyboard("o{Enter}")
    expect(onChange).toHaveBeenLastCalledWith("other")
  })

  it("shows the placeholder, muted, while no option matches", () => {
    render(<Harness initial="" options={[{ value: "a", label: "A" }]} placeholder="Add a measure…" />)
    const trigger = screen.getByRole("combobox", { name: "Binding" })
    expect(trigger).toHaveTextContent("Add a measure…")
    expect(trigger).toHaveAttribute("data-placeholder")
  })

  it("groups options under their labels", async () => {
    const user = userEvent.setup()
    render(<Harness options={[{ label: "Group-by fields", options: [{ value: "a", label: "A" }] }, { label: "Other fields", options: [{ value: "b", label: "B" }] }]} initial="b" />)
    await user.click(screen.getByRole("combobox", { name: "Binding" }))
    const listbox = await screen.findByRole("listbox")
    expect(within(listbox).getByText("Group-by fields")).toBeInTheDocument()
    expect(within(listbox).getAllByRole("option").map((o) => o.textContent)).toEqual(["A", "B"])
    expect(screen.getByRole("combobox", { name: "Binding" })).toHaveTextContent("B")
  })

  it("passes disabled and invalid on to the trigger and the hidden form input", () => {
    render(<Harness disabled invalid />)
    const trigger = screen.getByRole("combobox", { name: "Binding" })
    expect(trigger).toBeDisabled()
    expect(trigger).toHaveAttribute("aria-invalid", "true")
    expect(document.querySelector("input[name=binding]")).toHaveValue("paperback")
  })
})
