import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import type { BookFileMeta } from "@/lib/api/schemas/book"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { FilesSection } from "./files-section"

const file: BookFileMeta = { id: "f1", kind: "epub", filename: "dune.epub", mime: "application/epub+zip", size_bytes: 1200, created_at: "2024-01-01T00:00:00Z" } as BookFileMeta

describe("FilesSection (edit form)", () => {
  it("says so when a digital copy cannot be removed, instead of failing silently", async () => {
    installFetchMock().on("DELETE", "/api/v1/files/f1", { status: 500, json: { error: { code: "internal_error", message: "The disk is full." } } })
    renderWithProviders(<FilesSection bookId="b1" existing={[file]} />)
    await userEvent.click(screen.getByRole("button", { name: "Delete dune.epub" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full.")
    expect(screen.getByRole("button", { name: "Delete dune.epub" })).toBeEnabled()
  })
})
