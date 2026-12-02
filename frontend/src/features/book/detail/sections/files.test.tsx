import { screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../../../fixtures/books"
import { renderWithProviders } from "@/test/render"
import { FilesSection } from "./files"

const auth = vi.hoisted(() => ({ authenticated: false }))
vi.mock("@/lib/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/lib/api/hooks")>()), useAuth: () => ({ authenticated: auth.authenticated }) }))

const book = toApiBook(FIXTURE_BOOKS.find((b) => b.id === "b03")!)

describe("FilesSection", () => {
  it("lists copies with read and download actions for visitors, nothing to change", () => {
    auth.authenticated = false
    renderWithProviders(<FilesSection book={book} />)
    expect(screen.getAllByRole("link", { name: /Read online/ })).toHaveLength(2)
    expect(screen.getAllByRole("link", { name: /Download/ })).toHaveLength(2)
    expect(screen.queryByRole("button", { name: /^Delete / })).not.toBeInTheDocument()
    expect(screen.queryByText("Choose files")).not.toBeInTheDocument()
  })
  it("links to a specific file in the reader", () => {
    auth.authenticated = false
    renderWithProviders(<FilesSection book={book} />)
    expect(screen.getAllByRole("link", { name: /Read online/ })[0]).toHaveAttribute("href", `/books/${book.id}/read?file=${book.files[0].id}`)
  })
  it("gives the owner delete buttons and an upload drop zone", () => {
    auth.authenticated = true
    renderWithProviders(<FilesSection book={book} />)
    expect(screen.getAllByRole("button", { name: /^Delete / })).toHaveLength(2)
    expect(screen.getByRole("button", { name: "Choose files" })).toBeInTheDocument()
  })
  it("invites visitors nowhere when there are no copies", () => {
    auth.authenticated = false
    renderWithProviders(<FilesSection book={{ ...book, files: [] }} />)
    expect(screen.getByText("No digital copies.")).toBeInTheDocument()
  })
})
