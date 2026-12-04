import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import type { BookFileMeta } from "@/lib/api/schemas/book"
import { installFakeXhr } from "@/test/fake-xhr"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { FilesSection } from "./files-section"
import { Sections } from "./form-parts"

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

describe("FilesSection uploads in flight", () => {
  it("tells the form while an upload runs, so the unsaved guard can hold the page", async () => {
    installFetchMock()
    const xhr = installFakeXhr()
    const onUploadingChange = vi.fn()
    renderWithProviders(<FilesSection bookId="b1" onUploadingChange={onUploadingChange} />)
    await userEvent.upload(screen.getByTestId("digital-file-input"), new File(["x"], "dune.epub", { type: "application/epub+zip" }))
    await waitFor(() => expect(onUploadingChange).toHaveBeenLastCalledWith(true))
    act(() => xhr.last().reply(201, file))
    await waitFor(() => expect(onUploadingChange).toHaveBeenLastCalledWith(false))
  })

  it("survives the Digital copy section being collapsed: its panel stays mounted", () => {
    render(<Sections ids={["general", "files"]} open={[]} onOpenChange={() => undefined} render={(id) => <p>{id} body</p>} />)
    expect(screen.queryByText("general body")).not.toBeInTheDocument()
    expect(screen.getByText("files body")).toBeInTheDocument()
  })
})
