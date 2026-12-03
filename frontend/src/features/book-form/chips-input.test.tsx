import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it } from "vitest"
import { ChipsInput } from "./chips-input"

const OPTIONS = [{ value: "Science fiction", count: 5 }, { value: "Fantasy", count: 3 }]

function Harness({ initial = [] as string[] }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <ChipsInput label="Tags" value={value} onChange={setValue} options={OPTIONS} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </>
  )
}

const chips = () => JSON.parse(screen.getByTestId("value").textContent ?? "[]") as string[]

describe("ChipsInput", () => {
  it("a comma commits the text as typed, not the highlighted suggestion", async () => {
    render(<Harness />)
    await userEvent.type(screen.getByRole("combobox", { name: "Tags" }), "Sci,")
    expect(chips()).toEqual(["Sci"])
  })

  it("a comma on an empty field adds nothing, even while suggestions are showing", async () => {
    render(<Harness />)
    await userEvent.type(screen.getByRole("combobox", { name: "Tags" }), ",")
    expect(chips()).toEqual([])
  })

  it("Enter takes the highlighted suggestion", async () => {
    render(<Harness />)
    await userEvent.type(screen.getByRole("combobox", { name: "Tags" }), "Sci{Enter}")
    expect(chips()).toEqual(["Science fiction"])
  })

  it("Enter on an empty field is left to the form, which submits", async () => {
    render(<Harness initial={["Fantasy"]} />)
    await userEvent.type(screen.getByRole("combobox", { name: "Tags" }), "{Enter}")
    expect(chips()).toEqual(["Fantasy"])
  })
})
