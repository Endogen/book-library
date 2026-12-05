import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../../../fixtures/books"
import type { Book } from "@/lib/api/schemas"
import { localDateStamp } from "@/lib/time"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { HeroReview } from "../review"
import { LendingSection } from "./lending"
import { QuotesSection, pageLabel } from "./quotes"
import { ReadingSection } from "./reading"

const auth = vi.hoisted(() => ({ authenticated: false }))
vi.mock("@/lib/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/lib/api/hooks")>()), useAuth: () => ({ authenticated: auth.authenticated }) }))

const fixture = (id: string): Book => toApiBook(FIXTURE_BOOKS.find((b) => b.id === id)!)
const blank = (): Book => ({ ...fixture("b05"), readings: [], loans: [], quotes: [], review: null, read_status: "unread", current_page: null })
const asOwner = () => (auth.authenticated = true)
const asVisitor = () => (auth.authenticated = false)

describe("ReadingSection", () => {
  it("shows the open read's progress, and lets the owner move the bookmark", async () => {
    asOwner()
    const mock = installFetchMock().on("PATCH", "/api/v1/books/b03", (req) => ({ json: { ...fixture("b03"), ...(req.body as object) } }))
    renderWithProviders(<ReadingSection book={fixture("b03")} />)
    expect(screen.getByRole("progressbar", { name: "Reading progress" })).toHaveAttribute("aria-valuenow", "45")
    expect(screen.getByText(/since Aug 20, 2024/)).toBeInTheDocument()
    const page = screen.getByRole("spinbutton", { name: "I am on page" })
    expect(page).toHaveValue(214)
    await userEvent.clear(page)
    await userEvent.type(page, "250{Enter}")
    await waitFor(() => expect(mock.callsTo("PATCH", "/api/v1/books/b03").map((c) => c.body)).toEqual([{ current_page: 250 }]))
    expect(screen.getByRole("button", { name: /Finished/ })).toBeInTheDocument()
    expect(within(screen.getByRole("list", { name: "Reading log" })).getAllByRole("listitem")).toHaveLength(1)
  })

  it("shows visitors the log without any control", () => {
    asVisitor()
    const book = { ...fixture("b01"), readings: fixture("b01").readings.map((r) => ({ ...r, note: null })) }
    renderWithProviders(<ReadingSection book={book} />)
    expect(screen.getByText("Read twice")).toBeInTheDocument()
    expect(within(screen.getByRole("list", { name: "Reading log" })).getAllByRole("listitem")).toHaveLength(2)
    expect(screen.getByText("Feb 1 – Feb 28, 2024")).toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  it("invites the owner quietly when nothing is logged, and starts a read today", async () => {
    asOwner()
    const mock = installFetchMock().on("POST", "/api/v1/books/b05/readings", (req) => ({ status: 201, json: { id: "r1", book_id: "b05", started_on: null, finished_on: null, note: null, created_at: "x", updated_at: "x", ...(req.body as object) } }))
    const { client } = renderWithProviders(<ReadingSection book={blank()} />)
    const invalidate = vi.spyOn(client, "invalidateQueries")
    expect(screen.getByText(/No reads logged yet/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Start reading" }))
    await waitFor(() => expect(mock.callsTo("POST", "/api/v1/books/b05/readings").map((c) => c.body)).toEqual([{ outcome: "reading", started_on: localDateStamp() }]))
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["books"] }))
  })

  it("offers Read again on a finished book, and checks the dates of a logged read", async () => {
    asOwner()
    renderWithProviders(<ReadingSection book={fixture("b01")} />)
    expect(screen.getByRole("button", { name: "Read again" })).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Log a past read" }))
    const dialog = screen.getByRole("dialog", { name: "Log a read" })
    expect(within(dialog).queryByRole("radio", { name: /Still reading/ })).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText("Started"), "2020-05-02")
    await userEvent.type(within(dialog).getByLabelText("Finished"), "2020-05-01")
    expect(within(dialog).getByRole("alert")).toHaveTextContent("before the day it started")
    expect(within(dialog).getByRole("button", { name: "Log read" })).toBeDisabled()
  })
})

describe("LendingSection", () => {
  it("shows who has the book, since when, and that it is overdue; Returned closes the loan today", async () => {
    asOwner()
    const mock = installFetchMock().on("PATCH", "/api/v1/books/b09/loans/b09-loan-2", (req) => ({ json: { ...fixture("b09").loans[1], ...(req.body as object) } }))
    renderWithProviders(<LendingSection book={fixture("b09")} />)
    const card = screen.getByText("Jonas").closest("[data-open-loan]") as HTMLElement
    expect(within(card).getByText("Overdue")).toBeInTheDocument()
    expect(within(card).getByText(/overdue$/)).toBeInTheDocument()
    expect(within(screen.getByRole("list", { name: "Past loans" })).getByText("Mira")).toBeInTheDocument()
    await userEvent.click(within(card).getByRole("button", { name: "Returned" }))
    await waitFor(() => expect(mock.callsTo("PATCH", "/api/v1/books/b09/loans/b09-loan-2").map((c) => c.body)).toEqual([{ returned_on: localDateStamp() }]))
  })

  it("is a quiet line with a Lend button when the book is home, and the dialog asks who has it", async () => {
    asOwner()
    const mock = installFetchMock().on("POST", "/api/v1/books/b05/loans", (req) => ({ status: 201, json: { id: "l1", book_id: "b05", due_on: null, returned_on: null, note: null, created_at: "x", updated_at: "x", ...(req.body as object) } }))
    renderWithProviders(<LendingSection book={blank()} />)
    expect(screen.getByText(/On your shelf/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Lend it" }))
    const dialog = screen.getByRole("dialog", { name: "Lend this book" })
    await userEvent.click(within(dialog).getByRole("button", { name: "Lend" }))
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Who has the book?")
    await userEvent.type(within(dialog).getByLabelText("Lent to"), "Anna")
    await userEvent.click(within(dialog).getByRole("button", { name: "Lend" }))
    await waitFor(() => expect(mock.callsTo("POST", "/api/v1/books/b05/loans").map((c) => c.body)).toEqual([{ borrower: "Anna", lent_on: localDateStamp(), due_on: null, note: null }]))
  })
})

describe("QuotesSection", () => {
  it("shows passages with their page; visitors get no controls", () => {
    asVisitor()
    renderWithProviders(<QuotesSection book={fixture("b03")} />)
    expect(within(screen.getByRole("list", { name: "Quotes" })).getAllByRole("listitem")).toHaveLength(3)
    expect(screen.getByText("p. 55")).toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  it("hides itself from visitors when empty, and invites the owner", () => {
    asVisitor()
    const { container } = renderWithProviders(<QuotesSection book={blank()} />)
    expect(container).toBeEmptyDOMElement()
    asOwner()
    renderWithProviders(<QuotesSection book={blank()} />)
    expect(screen.getByRole("button", { name: "Add a quote" })).toBeInTheDocument()
  })

  it("labels pages the way books print them", () => {
    expect(pageLabel("42")).toBe("p. 42")
    expect(pageLabel("42-43")).toBe("pp. 42–43")
    expect(pageLabel("xii")).toBe("p. xii")
    expect(pageLabel("Prologue")).toBe("Prologue")
    expect(pageLabel(null)).toBeNull()
  })
})

describe("HeroReview", () => {
  it("shows the review to visitors, and offers the owner to write one", () => {
    asVisitor()
    renderWithProviders(<HeroReview book={fixture("b06")} />)
    expect(screen.getByText(/A small, strange, kind book/)).toBeInTheDocument()
    expect(screen.getByText("The owner’s review")).toBeInTheDocument()
    asOwner()
    renderWithProviders(<HeroReview book={blank()} />)
    expect(screen.getByRole("button", { name: "Write a review" })).toBeInTheDocument()
  })
})
