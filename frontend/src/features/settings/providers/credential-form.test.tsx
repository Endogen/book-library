import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import type { Provider } from "@/lib/api/schemas"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { CredentialForm } from "./credential-form"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const provider: Provider = {
  key: "amazon",
  name: "Amazon",
  enabled: false,
  is_default: false,
  priority: 60,
  configured: false,
  capabilities: ["metadata", "price"],
  config_schema: [
    { field: "access_key", label: "Access key", secret: true, required: true },
    { field: "secret_key", label: "Secret key", secret: true, required: true },
    { field: "partner_tag", label: "Partner tag", secret: false, required: true },
  ],
  has_secrets: { access_key: true, secret_key: false },
  config: { partner_tag: "mytag-21" },
}

describe("CredentialForm", () => {
  it("never prefills or echoes a stored secret", () => {
    renderWithProviders(<CredentialForm provider={provider} />)
    const stored = screen.getByLabelText(/access key/i)
    expect(stored).toHaveValue("")
    expect(stored).toHaveAttribute("placeholder", "••• saved")
    expect(stored).toHaveAttribute("type", "password")
    expect(screen.getByLabelText(/partner tag/i)).toHaveValue("mytag-21")
  })

  it("sends only what changed and blanks the typed secret after saving", async () => {
    const user = userEvent.setup()
    const mock = installFetchMock().on("PUT", "/api/v1/providers/amazon", { json: { ok: true } })
    renderWithProviders(<CredentialForm provider={provider} />)
    await user.type(screen.getByLabelText(/secret key/i), "TYPED-SECRET")
    await user.click(screen.getByRole("button", { name: /save credentials/i }))
    await waitFor(() => expect(mock.callsTo("PUT", "/api/v1/providers/amazon")).toHaveLength(1))
    const body = mock.callsTo("PUT", "/api/v1/providers/amazon")[0].body as { config: Record<string, string> }
    expect(body.config.secret_key).toBe("TYPED-SECRET")
    // The stored access key was left blank, so it is not sent (the server keeps it).
    expect(body.config).not.toHaveProperty("access_key")
    await waitFor(() => expect(screen.getByLabelText(/secret key/i)).toHaveValue(""))
    expect(document.body.textContent).not.toContain("TYPED-SECRET")
  })

  it("blocks saving while a required field is missing", async () => {
    const user = userEvent.setup()
    const mock = installFetchMock()
    renderWithProviders(<CredentialForm provider={provider} />)
    await user.type(screen.getByLabelText(/partner tag/i), "x")
    await user.click(screen.getByRole("button", { name: /save credentials/i }))
    expect((await screen.findAllByRole("alert")).length).toBeGreaterThan(0)
    expect(mock.calls()).toHaveLength(0)
  })

  it("disables Test connection until the provider is configured and the form is clean", () => {
    renderWithProviders(<CredentialForm provider={provider} />)
    expect(screen.getByRole("button", { name: /test connection/i })).toBeDisabled()
  })
})
