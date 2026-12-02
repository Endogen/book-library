import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { LoginForm, validateSetup } from "./login-form"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

describe("validateSetup", () => {
  it("wants eight characters and a matching confirmation", () => {
    expect(validateSetup("short", "short").password).toMatch(/at least 8/i)
    expect(validateSetup("long enough", "different").confirm).toMatch(/do not match/i)
    expect(validateSetup("long enough", "long enough")).toEqual({})
  })
})

function firstRun() {
  return installFetchMock()
    .on("GET", "/api/v1/auth/me", { json: { authenticated: false, setup_required: true } })
    .on("POST", "/api/v1/auth/setup", { json: { authenticated: true, setup_required: false } })
}

describe("LoginForm, first-run setup", () => {
  it("explains what the password protects and shows a strength hint", async () => {
    const user = userEvent.setup()
    firstRun()
    renderWithProviders(<LoginForm />)
    expect(await screen.findByText(/only account/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText("New admin password"), "correct horse battery staple")
    expect(screen.getByText(/strength: strong/i)).toBeInTheDocument()
  })

  it("scolds only after a submit attempt, per field, and sends nothing", async () => {
    const user = userEvent.setup()
    const mock = firstRun()
    renderWithProviders(<LoginForm />)
    await user.type(await screen.findByLabelText("New admin password"), "short")
    expect(screen.queryByText(/at least 8 characters\./i, { selector: "[role=alert]" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /create password/i }))
    expect(await screen.findByText(/use at least 8 characters\./i)).toBeInTheDocument()
    expect(screen.getByText(/do not match/i)).toBeInTheDocument()
    expect(mock.callsTo("POST", "/api/v1/auth/setup")).toHaveLength(0)
  })

  it("creates the password and signs in", async () => {
    const user = userEvent.setup()
    const mock = firstRun()
    const onSuccess = vi.fn()
    renderWithProviders(<LoginForm onSuccess={onSuccess} />)
    await user.type(await screen.findByLabelText("New admin password"), "a good long passphrase")
    await user.type(screen.getByLabelText("Confirm password"), "a good long passphrase")
    await user.click(screen.getByRole("button", { name: /create password/i }))
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(mock.callsTo("POST", "/api/v1/auth/setup")[0].body).toEqual({ password: "a good long passphrase" })
  })

  it("lets the owner reveal what they typed", async () => {
    const user = userEvent.setup()
    firstRun()
    renderWithProviders(<LoginForm />)
    const field = await screen.findByLabelText("New admin password")
    expect(field).toHaveAttribute("type", "password")
    await user.click(screen.getByRole("button", { name: /show new admin password/i }))
    expect(field).toHaveAttribute("type", "text")
  })
})
