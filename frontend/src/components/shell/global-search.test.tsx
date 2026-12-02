import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GlobalSearch, searchHref } from "./global-search"

const push = vi.fn()
const replace = vi.fn()
let pathname = "/"
let search = ""

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(search),
}))

describe("searchHref", () => {
  it("writes ?q= and keeps other params on the collection", () => {
    expect(searchHref("/", new URLSearchParams("view=shelf&tag=a"), "dune")).toBe("/?view=shelf&tag=a&q=dune")
  })
  it("drops q when empty", () => {
    expect(searchHref("/", new URLSearchParams("q=old&view=list"), "")).toBe("/?view=list")
  })
  it("starts a clean search when leaving another page", () => {
    expect(searchHref("/settings", new URLSearchParams("x=1"), "dune")).toBe("/?q=dune")
  })
  it("returns bare / when nothing is left", () => {
    expect(searchHref("/", new URLSearchParams("q=old"), "")).toBe("/")
  })
})

describe("<GlobalSearch />", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    push.mockClear()
    replace.mockClear()
    pathname = "/"
    search = ""
  })
  afterEach(() => vi.useRealTimers())

  it("debounces typing into a single URL update", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<GlobalSearch />)
    await user.type(screen.getByRole("searchbox", { name: /search/i }), "dune")
    expect(replace).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(replace).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledWith("/?q=dune", { scroll: false })
  })

  it("navigates to / with push when searching from another page", async () => {
    pathname = "/settings"
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<GlobalSearch />)
    await user.type(screen.getByRole("searchbox"), "emma")
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(push).toHaveBeenCalledWith("/?q=emma", { scroll: false })
  })

  it("reflects the URL q in the field and clears it with the button", async () => {
    search = "q=hobbit"
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<GlobalSearch />)
    expect(screen.getByRole("searchbox")).toHaveValue("hobbit")
    await user.click(screen.getByRole("button", { name: /clear search/i }))
    expect(screen.getByRole("searchbox")).toHaveValue("")
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300)
    })
    expect(replace).toHaveBeenCalledWith("/", { scroll: false })
  })
})
