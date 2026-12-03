// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import GlobalError from "./global-error"

describe("global error page", () => {
  afterEach(() => vi.restoreAllMocks())

  it("is a whole document of its own, because it stands in for a root layout that failed", () => {
    const html = renderToStaticMarkup(<GlobalError error={new Error("boom")} retry={() => {}} />)
    expect(html.startsWith("<html")).toBe(true)
    expect(html).toContain("<body")
    expect(html.endsWith("</body></html>")).toBe(true)
    expect(html).toContain("The whole library came loose")
    expect(html).toContain("Try again")
  })

  it("does not show the technical message, and tries again on request", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const retry = vi.fn()
    const root = createRoot(document)
    await act(async () => root.render(<GlobalError error={new Error("secret stack detail")} retry={retry} />))
    expect(document.body.textContent).not.toContain("secret stack detail")
    await act(async () => document.querySelector("button")?.click())
    expect(retry).toHaveBeenCalledOnce()
    await act(async () => root.unmount())
  })
})
