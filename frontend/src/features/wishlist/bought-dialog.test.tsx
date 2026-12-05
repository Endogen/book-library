import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { wishItemSchema } from "@/lib/api/schemas"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { BoughtDialog } from "./bought-dialog"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

beforeEach(() => vi.clearAllMocks())

const ITEM = wishItemSchema.parse({ id: "w1", title: "Solaris", authors: ["Stanisław Lem"], barcode: "9780156027601", live_price: 18.5, live_currency: "GBP" })
const BOOK = { id: "b9", title: "Solaris", authors: ["Stanisław Lem"] }

describe("BoughtDialog", () => {
  it("starts from today's price in its currency and moves the wish into the collection", async () => {
    const user = userEvent.setup()
    const mock = installFetchMock().on("POST", "/api/v1/wishlist/w1/acquire", { status: 201, json: BOOK })
    const onClose = vi.fn()
    renderWithProviders(<BoughtDialog item={ITEM} siteCurrency="EUR" onClose={onClose} />)
    const price = screen.getByLabelText("Price paid")
    expect(price).toHaveValue("18.50")
    await user.clear(price)
    await user.type(price, "16,90")
    await user.type(screen.getByLabelText("Where"), "Foyles")
    await user.click(screen.getByRole("button", { name: "Add to collection" }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const body = mock.callsTo("POST", /acquire/)[0].body as Record<string, unknown>
    expect(body).toMatchObject({ buy_price: 16.9, buy_currency: "GBP", bought_at: "Foyles" })
    expect(body.buy_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(toast.success).toHaveBeenCalledWith("“Solaris” is in your collection", expect.anything())
  })

  it("refuses a price that is not one, before sending anything", async () => {
    const user = userEvent.setup()
    const mock = installFetchMock()
    renderWithProviders(<BoughtDialog item={ITEM} siteCurrency="EUR" onClose={() => undefined} />)
    await user.clear(screen.getByLabelText("Price paid"))
    await user.type(screen.getByLabelText("Price paid"), "cheap")
    expect(screen.getByRole("button", { name: "Add to collection" })).toBeDisabled()
    expect(screen.getByText(/type a price like 12.50/i)).toBeInTheDocument()
    expect(mock.calls()).toHaveLength(0)
  })

  it("explains a barcode the collection got meanwhile and links to that book", async () => {
    const user = userEvent.setup()
    installFetchMock().on("POST", "/api/v1/wishlist/w1/acquire", { status: 409, json: { error: { code: "barcode_exists", message: "A book with barcode 9780156027601 already exists", details: { book_id: "b1" } } } })
    const onClose = vi.fn()
    renderWithProviders(<BoughtDialog item={ITEM} siteCurrency="EUR" onClose={onClose} />)
    await user.click(screen.getByRole("button", { name: "Add to collection" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/already has a book with this barcode/i)
    expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute("href", "/books/b1")
    expect(onClose).not.toHaveBeenCalled()
  })
})
