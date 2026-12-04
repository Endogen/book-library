import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useEffect, useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { SettingsLayout, type SettingsPanels } from "./settings-page"
import { SETTINGS_TABS, type SettingsTab } from "./tabs"

const media = vi.hoisted(() => ({ mobile: false }))
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => media.mobile }))

let mounts = 0
function StatefulPanel() {
  const [text, setText] = useState("")
  useEffect(() => {
    mounts += 1
  }, [])
  return <input aria-label="Secret" value={text} onChange={(e) => setText(e.target.value)} />
}

const panels = Object.fromEntries(SETTINGS_TABS.map((t) => [t, () => (t === "api" ? <StatefulPanel /> : <p>{t} panel</p>)])) as SettingsPanels

function Harness() {
  const [tab, setTab] = useState<SettingsTab>("api")
  return <SettingsLayout tab={tab} onTab={setTab} panels={panels} />
}

describe("SettingsLayout", () => {
  it("keeps the open panel (and what it holds) when the viewport crosses the phone breakpoint", async () => {
    mounts = 0
    const { rerender } = render(<Harness />)
    await userEvent.type(screen.getByRole("textbox", { name: "Secret" }), "token-123")
    media.mobile = true
    rerender(<Harness />)
    media.mobile = false
    rerender(<Harness />)
    expect(mounts).toBe(1)
    expect(screen.getByRole("textbox", { name: "Secret" })).toHaveValue("token-123")
  })

  it("renders the rail tabs and the phone disclosures in one tree, with only the chosen panel mounted", async () => {
    render(<Harness />)
    expect(screen.getByRole("tab", { name: /API & MCP/ })).toHaveAttribute("aria-selected", "true")
    const disclosure = screen.getByRole("button", { name: /Providers/ })
    expect(disclosure).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText("providers panel")).not.toBeInTheDocument()
    await userEvent.click(disclosure)
    expect(screen.getByText("providers panel")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Providers/ })).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("tab", { name: /Providers/ })).toHaveAttribute("aria-selected", "true")
  })
})
