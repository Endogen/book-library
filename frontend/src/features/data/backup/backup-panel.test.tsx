import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { BackupPanel } from "./backup-panel"

const ZIP = { body: new Uint8Array([80, 75, 3, 4]), headers: { "content-type": "application/zip", "content-disposition": 'attachment; filename="backup.codex"' } }

beforeEach(() => {
  window.localStorage.clear()
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:test", revokeObjectURL: () => undefined }))
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined)
})

describe("BackupPanel", () => {
  it("backs up everything with one click and reports the saved file", async () => {
    const mock = installFetchMock().on("POST", "/api/v1/export", ZIP)
    renderWithProviders(<BackupPanel />)
    expect(screen.getByText(/no export has been made from this browser yet/i)).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole("button", { name: /back up now/i }))
    expect(await screen.findByText(/export saved as backup\.codex/i)).toBeInTheDocument()
    expect(mock.callsTo("POST", "/api/v1/export")[0].body).toEqual({ include_files: true, include_images: true })
    expect(screen.getByText(/last export:/i)).toBeInTheDocument()
  })

  it("says the backup did not finish, with the reason", async () => {
    installFetchMock().on("POST", "/api/v1/export", { status: 500, json: { error: { code: "export_integrity_error", message: "The archive could not be built." } } })
    renderWithProviders(<BackupPanel />)
    await userEvent.setup().click(screen.getByRole("button", { name: /back up now/i }))
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent(/the backup did not finish/i)
    expect(alert).toHaveTextContent("The archive could not be built.")
  })

  it("cancels a running backup and saves nothing", async () => {
    const user = userEvent.setup()
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (release = resolve))
    installFetchMock().on("POST", "/api/v1/export", async () => {
      await gate
      return ZIP
    })
    renderWithProviders(<BackupPanel />)
    await user.click(screen.getByRole("button", { name: /back up now/i }))
    await user.click(await screen.findByRole("button", { name: /^cancel$/i }))
    release()
    expect(await screen.findByText(/backup cancelled\. nothing was saved/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole("button", { name: /back up now/i })).toBeEnabled())
    expect(window.localStorage.length).toBe(0)
  })
})
