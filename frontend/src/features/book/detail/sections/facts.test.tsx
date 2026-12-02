import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../../../fixtures/books"
import { renderWithProviders } from "@/test/render"
import { BarcodeSvg, FactsSection } from "./facts"

const auth = vi.hoisted(() => ({ authenticated: false }))
vi.mock("@/lib/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/lib/api/hooks")>()), useAuth: () => ({ authenticated: auth.authenticated }) }))

describe("BarcodeSvg", () => {
  it("draws a labelled barcode with 95 modules worth of bars for a valid EAN-13", () => {
    const { container } = render(<BarcodeSvg code="9780141321073" />)
    expect(screen.getByRole("img", { name: "Barcode 9780141321073" })).toBeInTheDocument()
    expect(container.querySelectorAll("rect").length).toBeGreaterThan(25)
  })
  it("draws nothing for a code that is not a valid EAN-13", () => {
    const { container } = render(<BarcodeSvg code="12345" />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe("FactsSection", () => {
  const book = toApiBook(FIXTURE_BOOKS[0])
  it("shows the ISBN with a copy button and an unrated hint to visitors", () => {
    auth.authenticated = false
    renderWithProviders(<FactsSection book={{ ...book, rating: null }} />)
    expect(screen.getByRole("button", { name: "Copy barcode" })).toBeInTheDocument()
    expect(screen.getByText("Not rated")).toBeInTheDocument()
    expect(screen.queryByRole("slider", { name: "Rating" })).not.toBeInTheDocument()
  })
  it("lets the owner rate", () => {
    auth.authenticated = true
    renderWithProviders(<FactsSection book={book} />)
    expect(screen.getByRole("slider", { name: "Rating" })).toBeInTheDocument()
  })
})
