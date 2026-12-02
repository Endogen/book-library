import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { SectionFrame } from "./section-frame"

const media = vi.hoisted(() => ({ roomy: true }))
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => media.roomy }))

describe("SectionFrame", () => {
  it("is a plain heading with open content on wide screens", () => {
    media.roomy = true
    render(<SectionFrame id="about" title="About">content</SectionFrame>)
    expect(screen.getByRole("heading", { name: "About" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "About" })).not.toBeInTheDocument()
    expect(screen.getByText("content").closest("[hidden]")).toBeNull()
  })
  it("folds on phones and opens on tap", async () => {
    media.roomy = false
    render(<SectionFrame id="facts" title="Facts">ledger</SectionFrame>)
    const toggle = screen.getByRole("button", { name: "Facts" })
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    expect(screen.getByText("ledger").closest("[hidden]")).not.toBeNull()
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("ledger").closest("[hidden]")).toBeNull()
  })
  it("starts open on phones when asked to", () => {
    media.roomy = false
    render(<SectionFrame id="about" title="About" openOnPhones>text</SectionFrame>)
    expect(screen.getByRole("button", { name: "About" })).toHaveAttribute("aria-expanded", "true")
  })
})
