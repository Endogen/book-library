import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { installFetchMock, type FetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { AddWishDialog } from "./add-wish-dialog"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

beforeEach(() => vi.clearAllMocks())

const NO_MATCHES = { owned: [], wished: [] }
const created = (req: { body: unknown }) => ({ status: 201, json: { id: "w9", ...(req.body as object) } })

async function byHand(user: ReturnType<typeof userEvent.setup>, fields: { title: string; author?: string; isbn?: string }) {
  if (fields.title) await user.type(screen.getByLabelText(/^title/i), fields.title)
  if (fields.author) await user.type(screen.getByLabelText(/^author/i), fields.author)
  if (fields.isbn) await user.type(screen.getByLabelText(/^isbn/i), fields.isbn)
  await user.click(screen.getByRole("button", { name: "Continue" }))
}

const posted = (mock: FetchMock) => mock.callsTo("POST", "/api/v1/wishlist")[0]?.body as Record<string, unknown> | undefined

describe("AddWishDialog, by hand", () => {
  it("adds a written-down book with its priority, price and note", async () => {
    const user = userEvent.setup()
    const mock = installFetchMock().on("GET", /\/wishlist\/matches/, { json: NO_MATCHES }).on("POST", "/api/v1/wishlist", created)
    const onClose = vi.fn()
    renderWithProviders(<AddWishDialog tab="manual" onTab={() => undefined} onClose={onClose} siteCurrency="EUR" />)
    await byHand(user, { title: "Middlemarch", author: "George Eliot, ", isbn: "978-0-14-143954-9" })
    expect(screen.getByTestId("wish-preview-title")).toHaveTextContent("Middlemarch")
    await user.click(screen.getByRole("radio", { name: /high/i }))
    await user.type(screen.getByLabelText("I'd pay up to"), "12,5")
    await user.type(screen.getByLabelText(/note/i), "Any good hardback")
    await user.click(screen.getByRole("button", { name: "Add to wishlist" }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(posted(mock)).toEqual({
      title: "Middlemarch",
      authors: ["George Eliot"],
      barcode: "9780141439549",
      priority: "high",
      target_price: 12.5,
      target_currency: "EUR",
      notes: "Any good hardback",
    })
  })

  it("will not continue without a title or with an ISBN that fails its check digit", async () => {
    const user = userEvent.setup()
    installFetchMock()
    renderWithProviders(<AddWishDialog tab="manual" onTab={() => undefined} onClose={() => undefined} siteCurrency="EUR" />)
    await byHand(user, { title: "", isbn: "9780141439548" })
    expect(screen.getByText("A title is needed.")).toBeInTheDocument()
    expect(screen.getByLabelText(/^isbn/i)).toHaveAttribute("aria-invalid", "true")
    expect(screen.queryByTestId("wish-preview-title")).not.toBeInTheDocument()
  })

  it("blocks an edition that is owned already and links to it", async () => {
    const user = userEvent.setup()
    const owned = { id: "b4", title: "Middlemarch", authors: ["George Eliot"], barcode: "9780141439549", match: "barcode" }
    const mock = installFetchMock().on("GET", /\/wishlist\/matches/, { json: { owned: [owned], wished: [] } })
    renderWithProviders(<AddWishDialog tab="manual" onTab={() => undefined} onClose={() => undefined} siteCurrency="EUR" />)
    await byHand(user, { title: "Middlemarch", isbn: "9780141439549" })
    expect(await screen.findByText("You already own this edition")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /open it in your collection/i })).toHaveAttribute("href", "/books/b4")
    expect(screen.getByRole("button", { name: "Add to wishlist" })).toBeDisabled()
    expect(mock.callsTo("POST", "/api/v1/wishlist")).toHaveLength(0)
  })

  it("only warns about the same title owned in another edition", async () => {
    const user = userEvent.setup()
    const owned = { id: "b4", title: "Middlemarch", authors: ["George Eliot"], barcode: null, match: "title" }
    const mock = installFetchMock().on("GET", /\/wishlist\/matches/, { json: { owned: [owned], wished: [] } }).on("POST", "/api/v1/wishlist", created)
    renderWithProviders(<AddWishDialog tab="manual" onTab={() => undefined} onClose={() => undefined} siteCurrency="EUR" />)
    await byHand(user, { title: "Middlemarch", author: "George Eliot" })
    expect(await screen.findByText("You own a book with this title")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Add to wishlist" }))
    await waitFor(() => expect(posted(mock)?.title).toBe("Middlemarch"))
  })
})
