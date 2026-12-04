import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { AuthUiProvider } from "./auth-ui"
import { LoginPage } from "./login-page"

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "" }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace, refresh: vi.fn() }),
  usePathname: () => "/login",
  useSearchParams: () => new URLSearchParams(nav.search),
}))

async function signedInAt(search: string) {
  nav.search = search
  nav.replace.mockClear()
  installFetchMock().on("GET", "/api/v1/auth/me", { json: { authenticated: true } })
  renderWithProviders(
    <AuthUiProvider>
      <LoginPage />
    </AuthUiProvider>,
  )
  await waitFor(() => expect(nav.replace).toHaveBeenCalled())
  return nav.replace.mock.calls[0][0]
}

describe("LoginPage redirect after sign-in", () => {
  it("goes to the page it was asked to return to", async () => {
    expect(await signedInAt("next=%2Fsettings%3Ftab%3Ddata")).toBe("/settings?tab=data")
  })

  it.each(["https://evil.example/", "//evil.example", String.raw`/\evil.example`])("never leaves the site for %s", async (next) => {
    expect(await signedInAt(`next=${encodeURIComponent(next)}`)).toBe("/")
  })
})

describe("LoginPage sign-in", () => {
  it("redirects once, not once from the form and again from the auth change", async () => {
    nav.search = "next=%2Fsettings"
    nav.replace.mockClear()
    installFetchMock()
      .on("GET", "/api/v1/auth/me", { json: { authenticated: false, setup_required: false } })
      .on("POST", "/api/v1/auth/login", { json: { authenticated: true, setup_required: false } })
    renderWithProviders(
      <AuthUiProvider>
        <LoginPage />
      </AuthUiProvider>,
    )
    await userEvent.type(await screen.findByLabelText("Password"), "codex-password")
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/settings"))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(nav.replace).toHaveBeenCalledTimes(1)
  })
})
