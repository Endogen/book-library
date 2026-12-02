"use client"

import { ChartColumn } from "lucide-react"
import { useMemo } from "react"
import { CommandGroup, CommandItem } from "@/components/ui/command"
import { useAnalyticsCatalog } from "@/lib/api/analytics"
import { PRESET_LABELS } from "../filters/range-controls"
import { fromText } from "../model/quick-query"

/**
 * Command-palette group for analytics questions: typing "analytics: pages by decade" or "top 10 authors" offers to open
 * that exploration. The field catalog is only fetched once the text is long enough to be a question.
 */
export function QuickQueryGroup({ text, onGo }: { text: string; onGo: (href: string) => void }) {
  const wanted = text.trim().length >= 4
  const catalog = useAnalyticsCatalog({ enabled: wanted })
  const hit = useMemo(() => (wanted && catalog.data ? fromText(text, catalog.data) : null), [wanted, catalog.data, text])
  if (!hit) return null
  const range = hit.range ? PRESET_LABELS[hit.range as keyof typeof PRESET_LABELS] : null
  return (
    <CommandGroup heading="Analytics" forceMount>
      <CommandItem value={`analytics-query ${text}`} forceMount onSelect={() => onGo(hit.href)}>
        <ChartColumn aria-hidden="true" />
        <span className="truncate font-display">{hit.title}</span>
        <span className="truncate text-xs text-muted-foreground">{range ? `${range} · ` : ""}open in Explorer</span>
      </CommandItem>
    </CommandGroup>
  )
}
