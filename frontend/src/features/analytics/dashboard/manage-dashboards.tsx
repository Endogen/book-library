"use client"

import { useRoutePath } from "@/hooks/use-route-path"
import { ArrowDown, ArrowUp, Copy, LayoutTemplate, Plus, RotateCcw, Settings2, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useCreateDashboard, useDashboards, useDeleteDashboard, useReorderDashboards, useRestoreDashboards } from "@/lib/api/analytics"
import { useAuth } from "@/lib/api/hooks"
import { emptyGroup, toDashboardInput, type Dashboard } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { duplicateName, shiftIn, uniqueName } from "../model/dashboard-edit"
import { TEMPLATES, templateById, widgetsFromTemplate } from "../model/gallery"
import { dashboardPath } from "../shell/paths"

function NewDashboard({ names, onCreated }: { names: string[]; onCreated: (d: Dashboard) => void }) {
  const create = useCreateDashboard()
  const [name, setName] = useState("")
  const [template, setTemplate] = useState("blank")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const t = templateById(template)
    const finalName = name.trim() || uniqueName(t.id === "blank" ? "New dashboard" : t.name, names)
    try {
      onCreated(await create.mutateAsync({ name: finalName, global_filter: emptyGroup(), widgets: widgetsFromTemplate(t) }))
    } catch {
      toast.error("Could not create the dashboard. Check that you are signed in.")
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3 border border-border bg-card p-3">
      <h3 className="font-display text-sm font-medium">New dashboard</h3>
      <label className="grid gap-1 text-sm">
        Name
        <Input value={name} placeholder="New dashboard" onChange={(e) => setName(e.target.value)} className="h-9 touch:h-11" />
      </label>
      <fieldset className="space-y-1.5">
        <legend className="eyebrow mb-1">Start from</legend>
        {TEMPLATES.map((t) => (
          <label key={t.id} className={cn("flex min-h-11 cursor-pointer items-start gap-2 border p-2 text-sm", template === t.id ? "border-brass bg-accent" : "border-border hover:bg-muted")}>
            <input type="radio" name="template" className="mt-1" checked={template === t.id} onChange={() => setTemplate(t.id)} />
            <span>
              <span className="block font-medium">
                {t.name} {t.specs.length > 0 && <span className="font-normal text-muted-foreground">· {t.specs.length} widgets</span>}
              </span>
              <span className="block text-xs text-muted-foreground">{t.description}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <Button type="submit" disabled={create.isPending}>
        <Plus aria-hidden="true" /> {create.isPending ? "Creating…" : "Create dashboard"}
      </Button>
    </form>
  )
}

interface RowProps {
  dashboard: Dashboard
  first: boolean
  last: boolean
  busy: boolean
  onMove: (direction: -1 | 1) => void
  onDuplicate: () => void
  onDelete: () => void
}

function Row({ dashboard, first, last, busy, onMove, onDuplicate, onDelete }: RowProps) {
  return (
    <li className="flex items-center gap-1 border-b border-border py-1 last:border-b-0">
      <span className="min-w-0 flex-1 truncate px-1 text-sm">
        {dashboard.name}
        {dashboard.is_default && <span className="ml-2 text-xs text-muted-foreground">default</span>}
      </span>
      <Button variant="ghost" size="icon-sm" aria-label={`Move ${dashboard.name} up`} disabled={first || busy} onClick={() => onMove(-1)} className="touch:size-11">
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Move ${dashboard.name} down`} disabled={last || busy} onClick={() => onMove(1)} className="touch:size-11">
        <ArrowDown aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Duplicate ${dashboard.name}`} disabled={busy} onClick={onDuplicate} className="touch:size-11">
        <Copy aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${dashboard.name}`} disabled={busy} onClick={onDelete} className="text-oxblood touch:size-11">
        <Trash2 aria-hidden="true" />
      </Button>
    </li>
  )
}

function ConfirmDelete({ target, onCancel, onConfirm }: { target: Dashboard | null; onCancel: () => void; onConfirm: () => void }) {
  return (
    <AlertDialog open={target !== null} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-display">Delete “{target?.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            Its {target?.widgets.length ?? 0} widgets go with it.{target?.builtin ? " This is one of the starter dashboards; “Restore starter dashboards” brings it back." : " This cannot be undone."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            Delete dashboard
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const CLOSE_MS = 350

function useManage(close: () => void) {
  const router = useRouter()
  const pathname = useRoutePath()
  const list = useDashboards()
  const create = useCreateDashboard()
  const remove = useDeleteDashboard()
  const reorder = useReorderDashboards()
  const restore = useRestoreDashboards()
  const dashboards = list.data ?? []
  const busy = create.isPending || remove.isPending || reorder.isPending || restore.isPending
  const attempt = async (job: () => Promise<unknown>, failure: string) => {
    try {
      await job()
    } catch {
      toast.error(failure)
    }
  }
  return {
    dashboards,
    busy,
    // Navigate once the dialog and the sheet behind it have finished closing: a route that streams in while a modal still
    // marks the page inert hydrates against HTML without those attributes.
    open: (d: Dashboard) => {
      close()
      window.setTimeout(() => router.push(dashboardPath(d)), CLOSE_MS)
    },
    move: (index: number, direction: -1 | 1) => attempt(() => reorder.mutateAsync(shiftIn(dashboards, index, direction).map((d) => d.id)), "Could not reorder the dashboards."),
    duplicate: (d: Dashboard) =>
      attempt(async () => {
        const copy = await create.mutateAsync({ ...toDashboardInput(d), name: duplicateName(d.name, dashboards.map((x) => x.name)), is_default: false })
        toast.success(`Created ${copy.name}`, { action: { label: "Open", onClick: () => router.push(dashboardPath(copy)) } })
      }, "Could not duplicate the dashboard."),
    remove: (d: Dashboard) =>
      attempt(async () => {
        await remove.mutateAsync(d.id)
        toast.success(`Deleted ${d.name}`)
        if (pathname === dashboardPath(d)) router.push("/analytics")
      }, "Could not delete the dashboard."),
    restore: () =>
      attempt(async () => {
        await restore.mutateAsync()
        toast.success("Starter dashboards restored")
      }, "Could not restore the starter dashboards."),
  }
}

/** Owner tools in the rail: create from a template, reorder, duplicate, delete, restore the starter set. */
export function ManageDashboards({ onNavigate }: { onNavigate?: () => void }) {
  const { authenticated } = useAuth()
  const [open, setOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Dashboard | null>(null)
  const m = useManage(() => {
    setOpen(false)
    onNavigate?.()
  })
  if (!authenticated) return null
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger render={<Button variant="ghost" size="sm" className="mt-1 ml-1 justify-start text-muted-foreground touch:min-h-11" />}>
          <Settings2 aria-hidden="true" /> Manage dashboards
        </DialogTrigger>
        <DialogContent className="max-h-[88dvh] gap-3 overflow-y-auto overflow-x-hidden sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">Manage dashboards</DialogTitle>
            <DialogDescription>Reorder the rail, copy a dashboard, or start a new one from a template.</DialogDescription>
          </DialogHeader>
          <ul aria-label="Dashboards" className="border border-border bg-card px-2">
            {m.dashboards.map((d, i) => (
              <Row key={d.id} dashboard={d} first={i === 0} last={i === m.dashboards.length - 1} busy={m.busy} onMove={(dir) => void m.move(i, dir)} onDuplicate={() => void m.duplicate(d)} onDelete={() => setPendingDelete(d)} />
            ))}
          </ul>
          <NewDashboard
            names={m.dashboards.map((d) => d.name)}
            onCreated={(d) => {
              toast.success(`Created ${d.name}`)
              m.open(d)
            }}
          />
          <Button variant="outline" size="sm" className="justify-self-start" disabled={m.busy} onClick={() => void m.restore()}>
            <RotateCcw aria-hidden="true" /> Restore starter dashboards
          </Button>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <LayoutTemplate className="size-3.5" aria-hidden="true" /> Restore only brings back starter dashboards that were deleted; your own edits stay.
          </p>
        </DialogContent>
      </Dialog>
      <ConfirmDelete
        target={pendingDelete}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) void m.remove(pendingDelete)
          setPendingDelete(null)
        }}
      />
    </>
  )
}
