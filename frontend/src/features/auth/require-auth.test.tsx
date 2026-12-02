import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { AuthUiProvider } from "./auth-ui"
import { RequireAuth } from "./require-auth"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/add",
  useSearchParams: () => new URLSearchParams(),
}))

function renderGate() {
  return renderWithProviders(
    <AuthUiProvider>
      <RequireAuth>
        <p>secret form</p>
      </RequireAuth>
    </AuthUiProvider>,
  )
}

describe("RequireAuth", () => {
  it("renders children once /auth/me says authenticated", async () => {
    installFetchMock().on("GET", "/api/v1/auth/me", { json: { authenticated: true } })
    renderGate()
    expect(await screen.findByText("secret form")).toBeInTheDocument()
  })

  it("shows a sign-in prompt instead of children when anonymous", async () => {
    installFetchMock().on("GET", "/api/v1/auth/me", { json: { authenticated: false } })
    renderGate()
    expect(await screen.findByRole("button", { name: /sign in/i })).toBeInTheDocument()
    expect(screen.queryByText("secret form")).not.toBeInTheDocument()
  })

  it("opens the login dialog, logs in, and reveals the children", async () => {
    let authed = false
    const mock = installFetchMock()
      .on("GET", "/api/v1/auth/me", () => ({ json: { authenticated: authed } }))
      .on("POST", "/api/v1/auth/login", () => {
        authed = true
        return { json: { authenticated: true } }
      })
    const user = userEvent.setup()
    renderGate()
    await user.click(await screen.findByRole("button", { name: /sign in/i }))
    await user.type(await screen.findByLabelText(/password/i), "hunter2")
    await user.click(screen.getByRole("button", { name: /^unlock$/i }))
    expect(await screen.findByText("secret form")).toBeInTheDocument()
    expect(mock.callsTo("POST", "/api/v1/auth/login")[0].body).toEqual({ password: "hunter2" })
  })

  it("shows the API error message on a wrong password", async () => {
    installFetchMock()
      .on("GET", "/api/v1/auth/me", { json: { authenticated: false } })
      .on("POST", "/api/v1/auth/login", { status: 401, json: { error: { code: "invalid_credentials", message: "Wrong password." } } })
    const user = userEvent.setup()
    renderGate()
    await user.click(await screen.findByRole("button", { name: /sign in/i }))
    await user.type(await screen.findByLabelText(/password/i), "nope")
    await user.click(screen.getByRole("button", { name: /^unlock$/i }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong password.")
  })

  it("offers first-run setup when the backend reports setup_required", async () => {
    installFetchMock().on("GET", "/api/v1/auth/me", { json: { authenticated: false, setup_required: true } })
    const user = userEvent.setup()
    renderGate()
    await user.click(await screen.findByRole("button", { name: /set up/i }))
    await waitFor(() => expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument())
    expect(screen.getByRole("button", { name: /create password/i })).toBeInTheDocument()
  })
})
