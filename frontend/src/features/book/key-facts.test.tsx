import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../fixtures/books"
import { LENGTH_UNIT_KEY } from "@/hooks/use-length-unit"
import { KeyFacts } from "./preview-body"

const withSize = (dimensions: Parameters<typeof toApiBook>[0]["dimensions"]) => ({ ...toApiBook(FIXTURE_BOOKS[1]), dimensions })

describe("KeyFacts size", () => {
  it("shows the measured size in the chosen unit next to binding and pages", () => {
    window.localStorage.setItem(LENGTH_UNIT_KEY, "cm")
    render(<KeyFacts book={withSize({ height_mm: 240, width_mm: 160, thickness_mm: 32 })} />)
    expect(screen.getByText("Size")).toBeInTheDocument()
    expect(screen.getByText("24.0 × 16.0 × 3.2 cm")).toBeInTheDocument()
  })

  it("has no size entry for an unmeasured book", () => {
    render(<KeyFacts book={withSize(null)} />)
    expect(screen.queryByText("Size")).not.toBeInTheDocument()
  })
})
