import { screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../../../fixtures/books"
import { renderWithProviders } from "@/test/render"
import { CollectorSection } from "./collector"

vi.mock("@/lib/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/lib/api/hooks")>()), useAuth: () => ({ authenticated: false }) }))

const book = { ...toApiBook(FIXTURE_BOOKS[0]), buy_date: "2024-03-18", started_date: "2024-03-20", read_date: null, notes: null }

describe("CollectorSection dates", () => {
  const zone = process.env.TZ
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  it.each(["America/Los_Angeles", "Europe/Berlin", "Pacific/Auckland"])("shows a calendar date as written, whatever the time zone (%s)", (tz) => {
    process.env.TZ = tz
    renderWithProviders(<CollectorSection book={book} />)
    expect(screen.getByText("March 20, 2024")).toBeInTheDocument()
    expect(screen.getByText(/on March 18, 2024/)).toBeInTheDocument()
  })
})
