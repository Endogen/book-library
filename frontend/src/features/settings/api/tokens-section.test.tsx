import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { TokensSection } from "./tokens-section"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const SECRET = "cdx_live_SUPER_SECRET_PLAINTEXT_0123456789"
const stored = { id: "t1", name: "Laptop", created_at: "2026-01-02T10:00:00Z", last_used_at: null }

function setup() {
  let list = [stored]
  const mock = installFetchMock()
    .on("GET", "/api/v1/tokens", () => ({ json: list }))
    .on("POST", "/api/v1/tokens", (req) => {
      const created = { ...stored, id: "t2", name: (req.body as { name: string }).name }
      list = [...list, created]
      return { status: 201, json: { ...created, token: SECRET } }
    })
    .on("DELETE", "/api/v1/tokens/t1", () => {
      list = []
      return { status: 204 }
    })
  const onUse = vi.fn()
  const view = renderWithProviders(<TokensSection onUseToken={onUse} />)
  return { mock, onUse, ...view }
}

type Client = ReturnType<typeof setup>["client"]

function storageHolds(store: Storage): boolean {
  return Array.from({ length: store.length }, (_, i) => store.key(i) ?? "").some((key) => key.includes(SECRET) || (store.getItem(key) ?? "").includes(SECRET))
}

/** Every place the plaintext could linger once the reveal dialog is gone. */
function leaks(client: Client): string[] {
  const checks: [string, boolean][] = [
    ["DOM text", document.body.textContent?.includes(SECRET) ?? false],
    ["input value", [...document.querySelectorAll("input")].some((i) => i.value.includes(SECRET))],
    ["local storage", storageHolds(window.localStorage)],
    ["session storage", storageHolds(window.sessionStorage)],
    ["mutation cache", JSON.stringify(client.getMutationCache().getAll().map((m) => m.state)).includes(SECRET)],
    ["query cache", JSON.stringify(client.getQueryCache().getAll().map((q) => q.state.data)).includes(SECRET)],
  ]
  return checks.filter(([, found]) => found).map(([where]) => where)
}

describe("TokensSection", () => {
  it("shows the plaintext token once, and leaves no copy anywhere after the dialog closes", async () => {
    const user = userEvent.setup()
    const { client } = setup()
    expect(await screen.findByText("Laptop")).toBeInTheDocument()

    await user.type(screen.getByLabelText("Token name"), "Claude Code")
    await user.click(screen.getByRole("button", { name: /create token/i }))

    const dialog = await screen.findByRole("dialog")
    const field = within(dialog).getByLabelText(/^Token/)
    expect(field).toHaveValue(SECRET)
    // While the dialog is open the secret is only in the readonly field, never in the caches.
    expect(client.getMutationCache().getAll().some((m) => JSON.stringify(m.state).includes(SECRET))).toBe(false)

    await user.click(screen.getByRole("button", { name: /i have copied it/i }))
    await waitFor(() => expect(screen.queryByText(/copy your new token now/i)).not.toBeInTheDocument())
    expect(leaks(client)).toEqual([])
    // The list refreshed and carries the metadata only.
    expect(await screen.findByText("Claude Code")).toBeInTheDocument()
  })

  it("hands the token to the connect guide in memory and drops it from the dialog", async () => {
    const user = userEvent.setup()
    const { onUse, client } = setup()
    await user.type(await screen.findByLabelText("Token name"), "Cursor")
    await user.click(screen.getByRole("button", { name: /create token/i }))
    await user.click(await screen.findByRole("button", { name: /use it in the connect guide/i }))
    expect(onUse).toHaveBeenCalledWith(SECRET)
    await waitFor(() => expect(screen.queryByText(/copy your new token now/i)).not.toBeInTheDocument())
    expect(leaks(client)).toEqual([])
  })

  it("rejects an empty name without calling the server", async () => {
    const user = userEvent.setup()
    const { mock } = setup()
    await screen.findByText("Laptop")
    await user.click(screen.getByRole("button", { name: /create token/i }))
    expect(await screen.findByRole("alert")).toBeInTheDocument()
    expect(mock.callsTo("POST", "/api/v1/tokens")).toHaveLength(0)
  })

  it("revokes only after confirmation", async () => {
    const user = userEvent.setup()
    const { mock } = setup()
    await user.click(await screen.findByRole("button", { name: "Revoke Laptop" }))
    expect(mock.callsTo("DELETE", "/api/v1/tokens/t1")).toHaveLength(0)
    await user.click(screen.getByRole("button", { name: /revoke token/i }))
    await waitFor(() => expect(mock.callsTo("DELETE", "/api/v1/tokens/t1")).toHaveLength(1))
    expect(await screen.findByText(/no tokens yet/i)).toBeInTheDocument()
  })
})
