"use client"

import { useLocalSetting } from "@/hooks/use-local-setting"

const STATES = ["open", "closed"] as const

/** Whether the wide-screen filter sidebar is showing: a per-browser choice, open until the owner hides it. */
export function useFilterSidebar() {
  const [state, setState] = useLocalSetting<(typeof STATES)[number]>("codex.filters.sidebar", "open", STATES)
  return { open: state === "open", setOpen: (open: boolean) => setState(open ? "open" : "closed") }
}
