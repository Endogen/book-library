"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { useAnalyticsQuery, useInsights } from "@/lib/api/analytics"
import type { AnalyticsCatalog, Widget } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { Builder } from "../explorer/builder"
import { ResultPanel } from "../explorer/result-panel"
import { toQuery, type ExplorerState } from "../model/explorer-state"
import { kindLabel, kindsOf } from "../model/insights"
import { stateOfWidget, widgetFromState } from "../model/widget-factory"
import { TextWidget } from "../widgets/text-widget"

interface Props {
  widget: Widget | null
  catalog: AnalyticsCatalog | null
  onApply: (widget: Widget) => void
  onClose: () => void
}

function Fields({ title, description, onTitle, onDescription }: { title: string; description: string; onTitle: (v: string) => void; onDescription: (v: string) => void }) {
  return (
    <div className="grid gap-3">
      <label className="grid gap-1 text-sm">
        Title
        <Input value={title} onChange={(e) => onTitle(e.target.value)} className="h-9 touch:h-11" />
      </label>
      <label className="grid gap-1 text-sm">
        Description <span className="text-xs text-muted-foreground">(shown on hover; optional)</span>
        <Input value={description} onChange={(e) => onDescription(e.target.value)} className="h-9 touch:h-11" />
      </label>
    </div>
  )
}

function TextFields({ markdown, onChange }: { markdown: string; onChange: (v: string) => void }) {
  return (
    <div className="grid gap-3 @lg:grid-cols-2">
      <label className="grid gap-1 text-sm">
        Text (light markdown: **bold**, *italic*, `code`, [links](/analytics), lists, # headings)
        <Textarea value={markdown} rows={8} onChange={(e) => onChange(e.target.value)} className="font-mono text-sm" />
      </label>
      <div className="border border-border bg-card p-3" aria-label="Preview">
        <TextWidget markdown={markdown} />
      </div>
    </div>
  )
}

function InsightFields({ kinds, limit, onKinds, onLimit }: { kinds: string[]; limit: number; onKinds: (k: string[]) => void; onLimit: (n: number) => void }) {
  const items = useInsights(24).data?.items
  const available = useMemo(() => kindsOf(items ?? []), [items])
  const toggle = (k: string) => onKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k])
  return (
    <div className="grid gap-3">
      <div role="group" aria-label="Kinds of insight" className="flex flex-wrap gap-1.5">
        {available.map((k) => (
          <button key={k} type="button" aria-pressed={kinds.includes(k)} onClick={() => toggle(k)} className={cn("inline-flex h-8 items-center border px-2.5 text-sm touch:h-11", kinds.includes(k) ? "border-brass bg-accent font-medium" : "border-border hover:bg-muted")}>
            {kindLabel(k)}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{kinds.length ? "Only the selected kinds are shown." : "No kind selected: every kind is shown."}</p>
      <label className="grid max-w-32 gap-1 text-sm">
        Show at most
        <Input type="number" min={1} max={24} value={limit} onChange={(e) => onLimit(Math.min(24, Math.max(1, Math.floor(Number(e.target.value) || 1))))} className="h-9 touch:h-11" />
      </label>
    </div>
  )
}

function QueryFields({ catalog, state, onState }: { catalog: AnalyticsCatalog; state: ExplorerState; onState: (s: ExplorerState | ((s: ExplorerState) => ExplorerState)) => void }) {
  return (
    <div className="grid gap-5 @3xl:grid-cols-[18rem_minmax(0,1fr)]">
      <div className="min-w-0 border border-border bg-card p-3">
        <Builder catalog={catalog} state={state} onChange={(next) => onState(next)} />
      </div>
      <ResultPanel catalog={catalog} state={state} onChart={(chart) => onState((s) => ({ ...s, chart }))} />
    </div>
  )
}

interface Draft {
  title: string
  description: string
  viz: Record<string, unknown>
  state: ExplorerState
}

const isStatic = (w: Widget) => w.type === "text" || w.type === "insight"

/** The widget after the sheet's edits: static widgets keep their viz, chart widgets take everything from the builder. */
function applyEdit(widget: Widget, draft: Draft, catalog: AnalyticsCatalog | null, rows: number | null): Widget {
  const base = { ...widget, title: draft.title.trim(), description: draft.description.trim() || null }
  return isStatic(widget) ? { ...base, viz: draft.viz } : widgetFromState(base, draft.state, catalog, rows)
}

function TypeFields({ widget, draft, catalog, patch }: { widget: Widget; draft: Draft; catalog: AnalyticsCatalog | null; patch: (p: Partial<Draft>) => void }) {
  const { viz } = draft
  const setViz = (extra: Record<string, unknown>) => patch({ viz: { ...viz, ...extra } })
  if (widget.type === "text") return <TextFields markdown={typeof viz.markdown === "string" ? viz.markdown : ""} onChange={(markdown) => setViz({ markdown })} />
  if (widget.type === "insight") return <InsightFields kinds={Array.isArray(viz.kinds) ? (viz.kinds as string[]) : []} limit={typeof viz.limit === "number" ? viz.limit : 6} onKinds={(kinds) => setViz({ kinds })} onLimit={(limit) => setViz({ limit })} />
  if (!catalog) return null
  return <QueryFields catalog={catalog} state={draft.state} onState={(next) => patch({ state: typeof next === "function" ? next(draft.state) : next })} />
}

function EditorBody({ widget, catalog, onApply, onClose }: Omit<Props, "widget"> & { widget: Widget }) {
  const [draft, setDraft] = useState<Draft>(() => ({ title: widget.title, description: widget.description ?? "", viz: widget.viz, state: stateOfWidget(widget) }))
  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }))
  const rows = useAnalyticsQuery(toQuery(draft.state), { enabled: !!widget.query }).data?.rows.length ?? null
  return (
    <>
      <SheetHeader>
        <SheetTitle className="font-display">Configure widget</SheetTitle>
        <SheetDescription>Changes apply to this widget only, and can be undone.</SheetDescription>
      </SheetHeader>
      <div className="@container min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4">
        <Fields title={draft.title} description={draft.description} onTitle={(title) => patch({ title })} onDescription={(description) => patch({ description })} />
        <TypeFields widget={widget} draft={draft} catalog={catalog} patch={patch} />
      </div>
      <SheetFooter className="flex-row justify-end gap-2 border-t border-border">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => onApply(applyEdit(widget, draft, catalog, rows))}>Apply</Button>
      </SheetFooter>
    </>
  )
}

/** Side sheet to configure one widget: title, query (the Explorer's builder with a live preview), chart type, text. */
export function WidgetEditor({ widget, catalog, onApply, onClose }: Props) {
  return (
    <Sheet open={widget !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="gap-3 data-[side=right]:w-full data-[side=right]:sm:max-w-4xl" aria-label="Configure widget">
        {widget && <EditorBody key={widget.id} widget={widget} catalog={catalog} onApply={onApply} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  )
}
