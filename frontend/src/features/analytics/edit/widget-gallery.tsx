"use client"

import { Lightbulb, Type, type LucideIcon } from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { CHART_META } from "../explorer/result-panel"
import { GALLERY, type GalleryEntry } from "../model/gallery"
import type { NewWidget } from "../model/widget-factory"

const STATIC_ICONS: Record<"insight" | "text", LucideIcon> = { insight: Lightbulb, text: Type }

function iconOf(type: GalleryEntry["type"]): LucideIcon {
  return type === "insight" || type === "text" ? STATIC_ICONS[type] : CHART_META[type].icon
}

/** Pick a widget type to add; it lands in the first free slot and its configuration opens. */
export function WidgetGallery({ open, onOpenChange, onAdd }: { open: boolean; onOpenChange: (open: boolean) => void; onAdd: (spec: NewWidget) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="gap-3 data-[side=right]:w-full data-[side=right]:sm:max-w-lg" aria-label="Widget gallery">
        <SheetHeader>
          <SheetTitle className="font-display">Add a widget</SheetTitle>
          <SheetDescription>Pick a starting point; you can change what it shows right after.</SheetDescription>
        </SheetHeader>
        <ul className="grid min-h-0 flex-1 gap-2 overflow-y-auto px-4 pb-4 sm:grid-cols-2">
          {GALLERY.map((g) => {
            const Icon = iconOf(g.type)
            return (
              <li key={g.type}>
                <button
                  type="button"
                  onClick={() => {
                    onAdd(g.spec)
                    onOpenChange(false)
                  }}
                  className="flex h-full min-h-16 w-full items-start gap-3 border border-border bg-card p-3 text-left transition-colors hover:border-brass hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <Icon className="mt-0.5 size-5 shrink-0 text-brass-text" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block font-display text-sm font-medium">{g.label}</span>
                    <span className="block text-xs text-muted-foreground">{g.description}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </SheetContent>
    </Sheet>
  )
}
