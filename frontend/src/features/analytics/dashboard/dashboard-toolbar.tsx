"use client"

import { Check, CircleAlert, LoaderCircle, Pencil, Plus, Redo2, Undo2 } from "lucide-react"
import { useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { AnalyticsCatalog } from "@/lib/api/schemas/analytics"
import { DashboardSettings } from "../edit/dashboard-settings"
import type { DashboardEditor } from "../edit/use-dashboard-editor"
import type { SaveStatus } from "../model/saver"

const STATUS: Record<SaveStatus, string> = { idle: "", dirty: "Unsaved changes", saving: "Saving…", saved: "All changes saved", error: "Could not save" }

function SaveState({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  const Icon = status === "saved" ? Check : status === "error" ? CircleAlert : LoaderCircle
  return (
    <p role="status" aria-live="polite" className={status === "error" ? "flex items-center gap-1.5 text-sm text-oxblood" : "flex items-center gap-1.5 text-sm text-muted-foreground"}>
      {status !== "idle" && <Icon className={status === "saving" ? "size-4 animate-spin" : "size-4"} aria-hidden="true" />}
      {STATUS[status]}
      {status === "error" && (
        <button type="button" onClick={onRetry} className="min-h-6 font-medium underline underline-offset-2 touch:min-h-11">
          Retry
        </button>
      )}
    </p>
  )
}

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))

/** Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z and Ctrl+Y redo, unless a text field has focus (it has its own undo). */
function useUndoKeys(editor: DashboardEditor) {
  const { active, undo, redo } = editor
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || isTyping(e.target)) return
      const key = e.key.toLowerCase()
      if (key === "z") {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (key === "y") {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [active, undo, redo])
}

interface Props {
  editor: DashboardEditor
  catalog: AnalyticsCatalog | null
  /** Owner only. */
  canEdit: boolean
  onAdd: () => void
}

function EditControls({ editor, catalog, onAdd }: Omit<Props, "canEdit">) {
  const { dashboard, edit } = editor
  return (
    <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Edit dashboard">
      <Button variant="ghost" size="sm" onClick={editor.undo} disabled={!editor.canUndo} aria-label="Undo (Ctrl+Z)" className="touch:min-h-11">
        <Undo2 aria-hidden="true" /> Undo
      </Button>
      <Button variant="ghost" size="sm" onClick={editor.redo} disabled={!editor.canRedo} aria-label="Redo (Ctrl+Shift+Z)" className="touch:min-h-11">
        <Redo2 aria-hidden="true" /> Redo
      </Button>
      <Button variant="outline" size="sm" onClick={onAdd} className="touch:min-h-11">
        <Plus aria-hidden="true" /> Add widget
      </Button>
      <DashboardSettings dashboard={dashboard} catalog={catalog} onFilter={(global_filter) => edit((d) => ({ ...d, global_filter }), "filter")} onRange={(date_range) => edit((d) => ({ ...d, date_range }))} />
      <Button size="sm" onClick={() => void editor.exit()} className="touch:min-h-11">
        <Check aria-hidden="true" /> Done
      </Button>
    </div>
  )
}

/** Title row of a dashboard: the name, and for the owner the edit-mode switch and its controls (undo, add, settings, save state). */
export function DashboardToolbar({ editor, catalog, canEdit, onAdd }: Props) {
  useUndoKeys(editor)
  const { dashboard, active } = editor
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-1">{active ? "Editing dashboard" : "Dashboard"}</p>
          {active ? (
            <Input aria-label="Dashboard name" value={dashboard.name} onChange={(e) => editor.edit((d) => ({ ...d, name: e.target.value }), "name")} className="h-12 max-w-xl font-display text-[length:var(--text-headline)] leading-tight font-medium md:text-[length:var(--text-headline)]" />
          ) : (
            <h1 className="font-display text-headline leading-tight font-medium">{dashboard.name}</h1>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {active && <SaveState status={editor.status} onRetry={editor.retry} />}
          {canEdit && !active && (
            <Button variant="outline" size="sm" onClick={editor.enter} className="touch:min-h-11">
              <Pencil aria-hidden="true" /> Edit dashboard
            </Button>
          )}
        </div>
      </div>
      {active && <EditControls editor={editor} catalog={catalog} onAdd={onAdd} />}
    </div>
  )
}
