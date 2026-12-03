import { zodResolver } from "@hookform/resolvers/zod"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { FormProvider, useForm, useWatch } from "react-hook-form"
import { describe, expect, it } from "vitest"
import { LENGTH_UNIT_KEY } from "@/hooks/use-length-unit"
import { DimensionsSection } from "./dimensions-section"
import { EMPTY_VALUES, bookFormSchema, type BookFormValues } from "./model"

const OUTSIDE = { height_mm: "300", width_mm: "", thickness_mm: "" }

/** The section inside a real form; the stored values are printed so the test can read what the form would save. */
function Harness({ initial }: { initial?: Partial<BookFormValues> }) {
  const form = useForm<BookFormValues>({ resolver: zodResolver(bookFormSchema), defaultValues: { ...EMPTY_VALUES, title: "T", ...initial }, mode: "onChange" })
  const values = useWatch({ control: form.control })
  return (
    <FormProvider {...form}>
      <DimensionsSection />
      <output data-testid="stored">{JSON.stringify(values)}</output>
      <button type="button" onClick={() => form.reset({ ...form.getValues(), ...OUTSIDE })}>
        reset from outside
      </button>
    </FormProvider>
  )
}

const stored = () => JSON.parse(screen.getByTestId("stored").textContent ?? "{}") as BookFormValues

const field = (name: RegExp) => screen.getByRole("textbox", { name })

function start(unit: "cm" | "in", initial?: Partial<BookFormValues>) {
  window.localStorage.setItem(LENGTH_UNIT_KEY, unit)
  render(<Harness initial={initial} />)
}

describe("DimensionsSection", () => {
  it("takes what is typed in centimetres and stores millimetres", async () => {
    start("cm")
    await userEvent.type(field(/^height/i), "24")
    await userEvent.type(field(/^width/i), "16,5")
    await userEvent.type(field(/^thickness/i), "3.2")
    expect(stored()).toMatchObject({ height_mm: "240", width_mm: "165", thickness_mm: "32" })
  })

  it("keeps a half-typed decimal while the stored value is already converted", async () => {
    start("cm")
    await userEvent.type(field(/^height/i), "19.")
    expect(field(/^height/i)).toHaveValue("19.")
    expect(stored().height_mm).toBe("190")
  })

  it("shows stored millimetres in the chosen unit and converts the numbers when the unit is switched", async () => {
    start("cm", { height_mm: "241.3", width_mm: "160", thickness_mm: "30.5" })
    expect(field(/^height/i)).toHaveValue("24.13")
    await userEvent.click(screen.getByRole("radio", { name: "in" }))
    expect(field(/^height/i)).toHaveValue("9.5")
    expect(field(/^width/i)).toHaveValue("6.3")
    expect(field(/^thickness/i)).toHaveValue("1.2")
    expect(window.localStorage.getItem(LENGTH_UNIT_KEY)).toBe("in")
    expect(stored()).toMatchObject({ height_mm: "241.3", width_mm: "160", thickness_mm: "30.5" }) // nothing was edited
  })

  it("types inches into millimetres too", async () => {
    start("in")
    await userEvent.type(field(/^height/i), "7.8")
    expect(stored().height_mm).toBe("198.1")
  })

  it("follows values set from outside (a size preset, a restored draft)", async () => {
    start("cm")
    await userEvent.click(screen.getByRole("button", { name: /^Hardcover/ }))
    expect(field(/^height/i)).toHaveValue("23.5")
    expect(field(/^thickness/i)).toHaveValue("3.5")
    await userEvent.click(screen.getByRole("button", { name: "reset from outside" }))
    expect(field(/^height/i)).toHaveValue("30")
    expect(field(/^width/i)).toHaveValue("")
  })

  it("explains a bad number in the unit being typed", async () => {
    start("cm")
    await userEvent.type(field(/^height/i), "tall")
    expect(await screen.findByText("Enter a number, like 24.5")).toBeInTheDocument()
    await userEvent.clear(field(/^height/i))
    await userEvent.type(field(/^height/i), "250")
    expect(await screen.findByText("Between 0.1 and 100 cm")).toBeInTheDocument()
    expect(field(/^height/i)).toHaveAttribute("aria-invalid", "true")
  })

  it("says what is being measured", () => {
    start("cm")
    expect(screen.getByText(/Measured height × width × spine thickness/)).toBeInTheDocument()
  })
})
