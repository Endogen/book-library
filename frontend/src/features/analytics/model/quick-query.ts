import type { AnalyticsCatalog } from "@/lib/api/schemas/analytics"
import { serializeExplorer } from "./explorer-state"
import { parseIntent } from "./intent"
import { titleFor } from "./widget-factory"

export interface QuickQuery {
  title: string
  href: string
  range: string | null
}

/** A palette entry for text that reads as an analytics question, or null. */
export function fromText(text: string, catalog: AnalyticsCatalog): QuickQuery | null {
  const state = parseIntent(text, catalog)
  if (!state) return null
  return { title: titleFor(state, catalog), href: `/analytics/explore?${serializeExplorer(state).toString()}`, range: state.range && state.range !== "all" && typeof state.range === "string" ? state.range : null }
}
