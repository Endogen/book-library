import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../fixtures/books"
import { pickFile } from "./pick-file"
import { NoDigitalCopy, ReaderMessage } from "./reader-states"

const book = toApiBook(FIXTURE_BOOKS.find((b) => b.id === "b03")!)
const [pdf, txt] = book.files
const cbz = { ...txt, id: "m1", kind: "cbz" as const, filename: "x.cbz" }

describe("ReaderMessage", () => {
  it("offers the download and a way back for formats that cannot be read online", () => {
    render(<ReaderMessage book={book} file={cbz} kind="unsupported" message="Not available." />)
    expect(screen.getByRole("heading", { name: "This copy opens elsewhere" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Download x\.cbz/ })).toHaveAttribute("href", expect.stringContaining("/api/v1/files/m1?download=true"))
    expect(screen.getByRole("link", { name: "Back to the book" })).toHaveAttribute("href", `/books/${book.id}`)
  })
  it("explains load errors without losing the download", () => {
    render(<ReaderMessage book={book} file={pdf} kind="error" message="Boom." />)
    expect(screen.getByText("Boom.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Download/ })).toBeInTheDocument()
  })
  it("says so when a book has no file", () => {
    render(<NoDigitalCopy book={book} />)
    expect(screen.getByText(/nothing to read online/)).toBeInTheDocument()
  })
})

describe("pickFile", () => {
  it("prefers the requested file, then the remembered one", () => {
    expect(pickFile(book.files, txt.id, pdf.id)?.id).toBe(txt.id)
    expect(pickFile(book.files, null, pdf.id)?.id).toBe(pdf.id)
    expect(pickFile(book.files, "gone", null)).toBeNull()
  })
  it("opens the only readable file straight away and asks when it cannot decide", () => {
    expect(pickFile([cbz, txt], null, null)?.id).toBe(txt.id)
    expect(pickFile(book.files, null, null)).toBeNull()
    expect(pickFile([cbz], null, null)?.id).toBe("m1")
  })
})
