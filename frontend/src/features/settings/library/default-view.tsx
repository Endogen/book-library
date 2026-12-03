"use client"

import { toast } from "sonner"
import { useSetDefaultView, useSettings } from "@/lib/api/hooks"
import type { ViewMode } from "@/lib/api/schemas"
import { VIEW_LABELS, storeView } from "@/features/collection"
import { ChoiceGroup, FieldGroup, type Choice } from "@/components/codex/FormBlocks"

const VIEW_CHOICES: { value: ViewMode; hint: string }[] = [
  { value: "shelf", hint: "Spines on wooden shelves" },
  { value: "library", hint: "A grid of covers" },
  { value: "list", hint: "A ledger of columns" },
]

function ViewGlyph({ view }: { view: ViewMode }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.4 } as const
  return (
    <svg viewBox="0 0 48 32" className="h-8 w-12 text-brass-text" aria-hidden="true">
      {view === "shelf" && (
        <g {...common}>
          <path d="M3 29h42M6 29V10h5v19M13 29V5h4v24M19 29V9h6v20M27 29V7h4v22M33 29V12h5v17" />
        </g>
      )}
      {view === "library" && (
        <g {...common}>
          <rect x="4" y="4" width="10" height="14" />
          <rect x="19" y="4" width="10" height="14" />
          <rect x="34" y="4" width="10" height="14" />
          <rect x="4" y="21" width="10" height="8" />
          <rect x="19" y="21" width="10" height="8" />
          <rect x="34" y="21" width="10" height="8" />
        </g>
      )}
      {view === "list" && (
        <g {...common}>
          <path d="M4 7h40M4 15h40M4 23h40M4 31h40" />
          <path d="M4 4h6v6H4zM4 12h6v6H4zM4 20h6v6H4z" strokeWidth={1} />
        </g>
      )}
    </svg>
  )
}

const VIEW_OPTIONS: Choice<ViewMode>[] = VIEW_CHOICES.map((c) => ({ ...c, label: VIEW_LABELS[c.value], glyph: <ViewGlyph view={c.value} /> }))

/**
 * The account's default view. A card is a decision, not a draft: it shows as selected at once, saves on click
 * (rolling back with an error toast on failure) and also becomes THIS device's remembered view, so the effect is
 * visible the moment the owner returns to the collection. Other devices pick it up the first time they open it.
 */
export function DefaultViewField({ current }: { current: ViewMode }) {
  const query = useSettings()
  const save = useSetDefaultView()
  const selected = query.data?.ui.default_view ?? current
  const choose = (view: ViewMode) => {
    if (view === selected && !save.isError) return
    save.mutate(view, {
      onSuccess: () => {
        storeView(view)
        toast.success(`Default view: ${VIEW_LABELS[view]} saved`)
      },
      onError: (e) => toast.error(e.message),
    })
  }
  return (
    <FieldGroup title="Default view" description="Opens this view on new devices. Your choice here also applies to this device now.">
      <ChoiceGroup name="default-view" label="Default view" value={selected} options={VIEW_OPTIONS} onChange={choose} />
    </FieldGroup>
  )
}
