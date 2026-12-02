import { Cable, Library, Palette, PlugZap, ShieldCheck, type LucideIcon } from "lucide-react"

export const SETTINGS_TABS = ["providers", "library", "appearance", "security", "api"] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

export const DEFAULT_TAB: SettingsTab = "providers"

export interface TabInfo {
  id: SettingsTab
  label: string
  icon: LucideIcon
  summary: string
}

export const TAB_INFO: readonly TabInfo[] = [
  { id: "providers", label: "Providers", icon: PlugZap, summary: "Where books are looked up, in what order, with which keys." },
  { id: "library", label: "Library", icon: Library, summary: "Default view, list columns, currency and locale." },
  { id: "appearance", label: "Appearance", icon: Palette, summary: "Theme, motion and density on this device." },
  { id: "security", label: "Security", icon: ShieldCheck, summary: "Your password and sign-in." },
  { id: "api", label: "API & MCP", icon: Cable, summary: "Tokens, and how to connect an AI agent." },
]

export function parseTab(value: string | null | undefined): SettingsTab {
  return (SETTINGS_TABS as readonly string[]).includes(value ?? "") ? (value as SettingsTab) : DEFAULT_TAB
}
