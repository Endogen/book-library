import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../../../fixtures/books"
import { LENGTH_UNIT_KEY } from "@/hooks/use-length-unit"
import type { Book } from "@/lib/api/schemas"
import { AboutSection } from "./about"

const book = (dimensions: Book["dimensions"]): Book => ({ ...toApiBook(FIXTURE_BOOKS[1]), dimensions })

function show(dimensions: Book["dimensions"], unit?: "cm" | "in") {
  if (unit) window.localStorage.setItem(LENGTH_UNIT_KEY, unit)
  render(<AboutSection book={book(dimensions)} siblings={[]} />)
}

describe("AboutSection dimensions", () => {
  it("shows height × width × thickness in centimetres", () => {
    show({ height_mm: 240, width_mm: 160, thickness_mm: 32 }, "cm")
    expect(screen.getByText("Dimensions")).toBeInTheDocument()
    expect(screen.getByText("24.0 × 16.0 × 3.2 cm")).toBeInTheDocument()
  })

  it("honours the chosen unit", () => {
    show({ height_mm: 241.3, width_mm: 160, thickness_mm: 30.5 }, "in")
    expect(screen.getByText("9.50 × 6.30 × 1.20 in")).toBeInTheDocument()
  })

  it("marks the parts nobody measured", () => {
    show({ height_mm: 220, width_mm: null, thickness_mm: null }, "cm")
    expect(screen.getByText("22.0 × ? × ? cm")).toBeInTheDocument()
  })

  it("leaves the row out when there is nothing to say", () => {
    show(null, "cm")
    expect(screen.queryByText("Dimensions")).not.toBeInTheDocument()
    show({ height_mm: null, width_mm: null, thickness_mm: null }, "cm")
    expect(screen.queryByText("Dimensions")).not.toBeInTheDocument()
  })
})
