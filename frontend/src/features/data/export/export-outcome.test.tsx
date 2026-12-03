import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { ExportOutcome } from "./export-outcome"
import type { ExportRun } from "./use-export-run"

const show = (run: ExportRun, extra: { noun?: string } = {}) => {
  const onCancel = vi.fn()
  const onReset = vi.fn()
  render(<ExportOutcome run={run} onCancel={onCancel} onReset={onReset} {...extra} />)
  return { onCancel, onReset }
}

describe("ExportOutcome", () => {
  it("shows an indeterminate bar, never a made-up percentage, until the size is known", () => {
    show({ status: "running", progress: { loaded: 2048, total: null } })
    const bar = screen.getByRole("progressbar", { name: /export progress/i })
    expect(bar).not.toHaveAttribute("aria-valuenow")
    expect(screen.getByText("2.0 KB")).toBeInTheDocument()
  })

  it("shows a real percentage once the total is known", () => {
    show({ status: "running", progress: { loaded: 512, total: 2048 } })
    expect(screen.getByRole("progressbar", { name: /export progress/i })).toHaveAttribute("aria-valuenow", "25")
    expect(screen.getByText(/512 B of 2\.0 KB/)).toBeInTheDocument()
  })

  it("is indeterminate and says what it is doing before the first byte", () => {
    show({ status: "running", progress: null })
    expect(screen.getByText(/preparing the archive/i)).toBeInTheDocument()
    expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow")
  })

  it("counts in the unit it is given, so a run measured in books reads \"123 of 800 books\"", () => {
    render(<ExportOutcome run={{ status: "running", progress: { loaded: 123, total: 800 } }} onCancel={vi.fn()} onReset={vi.fn()} unit="book" />)
    expect(screen.getByText("123 of 800 books")).toBeInTheDocument()
    expect(screen.getByRole("progressbar", { name: /export progress/i })).toHaveAttribute("aria-valuenow", "15")
  })

  it("offers a cancel while running", async () => {
    const { onCancel } = show({ status: "running", progress: null })
    await userEvent.setup().click(screen.getByRole("button", { name: /cancel/i }))
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it("reports the saved file and lets the owner go again", async () => {
    const { onReset } = show({ status: "done", filename: "library.codex", bytes: 4, manifest: null })
    expect(screen.getByText(/export saved as library\.codex/i)).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole("button", { name: /export again/i }))
    expect(onReset).toHaveBeenCalledOnce()
  })

  it("says a failure did not finish, with the reason, as an alert", () => {
    show({ status: "error", message: "The archive could not be built." })
    expect(screen.getByRole("alert")).toHaveTextContent(/the export did not finish/i)
    expect(screen.getByRole("alert")).toHaveTextContent("The archive could not be built.")
  })

  it("says nothing was saved after a cancel", () => {
    show({ status: "cancelled" })
    expect(screen.getByRole("status")).toHaveTextContent(/export cancelled\. nothing was saved/i)
  })

  it("renders nothing while idle", () => {
    const { container } = render(<ExportOutcome run={{ status: "idle" }} onCancel={() => undefined} onReset={() => undefined} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("names the run for a backup", () => {
    show({ status: "error", message: "Disk full" }, { noun: "backup" })
    expect(screen.getByRole("alert")).toHaveTextContent(/the backup did not finish/i)
  })
})
