"use client"

import { ArrowDown, ArrowUp } from "lucide-react"
import { useId, useState } from "react"
import { toast } from "sonner"
import { Skeleton } from "@/components/ui/skeleton"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { EmptyState } from "@/components/codex/EmptyState"
import { Button } from "@/components/ui/button"
import { useSettings, useUpdateSettings } from "@/lib/api/hooks"
import type { AppSettings, ViewMode } from "@/lib/api/schemas"
import { BOOK_COLUMNS, columnByKey, type BookColumn } from "@/lib/book-columns"
import { ChoiceGroup, FieldGroup, FieldSelect, SaveBar, type Choice } from "../ui"
import { CURRENCIES, LOCALES, draftFromSettings, moveColumn, settingsPatch, toggleColumn, withCurrent, type LibraryDraft } from "./library-form"

const VIEW_CHOICES: { value: ViewMode; label: string; hint: string }[] = [
  { value: "shelf", label: "Shelf", hint: "Spines on wooden shelves" },
  { value: "library", label: "Library", hint: "A grid of covers" },
  { value: "list", label: "List", hint: "A ledger of columns" },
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

const VIEW_OPTIONS: Choice<ViewMode>[] = VIEW_CHOICES.map((c) => ({ ...c, glyph: <ViewGlyph view={c.value} /> }))

function ColumnRow({ columnKey, index, count, onMove, onRemove }: { columnKey: string; index: number; count: number; onMove: (d: -1 | 1) => void; onRemove: () => void }) {
  const column = columnByKey(columnKey)
  return (
    <li className="flex items-center gap-2 border-b border-border py-1 last:border-b-0">
      <span className="numeric w-6 text-right text-xs text-muted-foreground">{index + 1}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{column?.label ?? columnKey}</span>
      <Button type="button" size="icon-sm" variant="ghost" disabled={index === 0} aria-label={`Move ${column?.label ?? columnKey} up`} onClick={() => onMove(-1)}>
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button type="button" size="icon-sm" variant="ghost" disabled={index === count - 1} aria-label={`Move ${column?.label ?? columnKey} down`} onClick={() => onMove(1)}>
        <ArrowDown aria-hidden="true" />
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={columnKey === "title"} onClick={onRemove} aria-label={`Hide ${column?.label ?? columnKey}`}>
        Hide
      </Button>
    </li>
  )
}

function ColumnPicker({ draft, onChange }: { draft: LibraryDraft; onChange: (columns: string[]) => void }) {
  const idBase = useId()
  const hidden = BOOK_COLUMNS.filter((c) => !draft.columns.includes(c.key))
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      <div>
        <h4 className="eyebrow mb-2">Shown, in order</h4>
        <ol className="border border-border bg-paper-raised px-3" aria-label="Shown columns">
          {draft.columns.map((key, index) => (
            <ColumnRow key={key} columnKey={key} index={index} count={draft.columns.length} onMove={(d) => onChange(moveColumn(draft.columns, key, d))} onRemove={() => onChange(toggleColumn(draft.columns, key, false))} />
          ))}
        </ol>
      </div>
      <div>
        <h4 className="eyebrow mb-2">Available</h4>
        <AvailableColumns hidden={hidden} idBase={idBase} onAdd={(key) => onChange(toggleColumn(draft.columns, key, true))} />
      </div>
    </div>
  )
}

/** Hidden columns grouped by topic; scrolls inside its own box so the page stays short. */
function AvailableColumns({ hidden, idBase, onAdd }: { hidden: readonly BookColumn[]; idBase: string; onAdd: (key: string) => void }) {
  if (hidden.length === 0) return <p className="text-sm text-muted-foreground">Every column is shown.</p>
  const groups = [...new Set(hidden.map((c) => c.group))]
  return (
    <div className="max-h-[26rem] overflow-y-auto border border-border bg-paper-raised px-3 py-1" role="group" aria-label="Hidden columns">
      {groups.map((group) => (
        <fieldset key={group} className="border-b border-border py-1.5 last:border-b-0">
          <legend className="eyebrow py-1.5">{group}</legend>
          {hidden
            .filter((c) => c.group === group)
            .map((c) => (
              <Label key={c.key} htmlFor={`${idBase}-${c.key}`} className="min-h-11 cursor-pointer gap-3 px-1 font-normal">
                <Checkbox id={`${idBase}-${c.key}`} checked={false} onCheckedChange={() => onAdd(c.key)} />
                <span>{c.label}</span>
              </Label>
            ))}
        </fieldset>
      ))}
    </div>
  )
}

function Editor({ saved }: { saved: AppSettings }) {
  const [draft, setDraft] = useState(() => draftFromSettings(saved))
  const update = useUpdateSettings()
  const patch = settingsPatch(draft, saved)
  const set = <K extends keyof LibraryDraft>(key: K, value: LibraryDraft[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const save = () => {
    if (!patch) return
    update.mutate(patch, {
      onSuccess: (next) => {
        setDraft(draftFromSettings(next))
        toast.success("Library settings saved.")
      },
      onError: (e) => toast.error(e.message),
    })
  }
  const currencyId = useId()
  const localeId = useId()
  return (
    <div className="grid grid-cols-1 gap-6">
      <FieldGroup title="Default view" description="How the collection opens on a fresh device. Each device remembers the view you last chose.">
        <ChoiceGroup name="default-view" label="Default view" value={draft.default_view} options={VIEW_OPTIONS} onChange={(v) => set("default_view", v)} />
      </FieldGroup>
      <FieldGroup title="List columns" description="Which columns the list view shows, and in what order. The title is always shown.">
        <ColumnPicker draft={draft} onChange={(c) => set("columns", c)} />
      </FieldGroup>
      <FieldGroup title="Money and language" description="Used to format prices and dates across the library.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="grid grid-cols-1 gap-1.5">
            <Label htmlFor={currencyId}>Currency</Label>
            <FieldSelect id={currencyId} value={draft.currency} onChange={(e) => set("currency", e.target.value)}>
              {withCurrent(CURRENCIES, draft.currency).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </FieldSelect>
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            <Label htmlFor={localeId}>Locale</Label>
            <FieldSelect id={localeId} value={draft.locale} onChange={(e) => set("locale", e.target.value)}>
              {withCurrent(
                LOCALES.map((l) => l.value),
                draft.locale,
              ).map((value) => (
                <option key={value} value={value}>
                  {LOCALES.find((l) => l.value === value)?.label ?? value}
                </option>
              ))}
            </FieldSelect>
          </div>
        </div>
      </FieldGroup>
      <FieldGroup title="Live prices" description="Prices refresh when you open a book. To refresh the whole library in the background, start the server with BOOKLIB_PRICE_REFRESH_HOURS set (for example 24).">
        <code className="w-fit max-w-full overflow-x-auto border border-border bg-muted px-2 py-1 font-mono text-xs">BOOKLIB_PRICE_REFRESH_HOURS=24</code>
      </FieldGroup>
      <SaveBar dirty={patch !== null} pending={update.isPending} onSave={save} onReset={() => setDraft(draftFromSettings(saved))} />
    </div>
  )
}

export function LibraryPanel() {
  const query = useSettings()
  if (query.isPending) return <Skeleton className="h-64 w-full" />
  if (query.isError) {
    return <EmptyState role="alert" title="Settings could not be loaded" description={query.error.message} action={<Button onClick={() => query.refetch()}>Try again</Button>} />
  }
  // Remount the editor when the saved values change underneath it (another tab, an import).
  return <Editor saved={query.data} key={JSON.stringify(query.data)} />
}
