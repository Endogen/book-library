"use client"

import { LayoutDashboard } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { useCreateDashboard, useDashboards, useUpdateDashboard } from "@/lib/api/analytics"
import { useAuth } from "@/lib/api/hooks"
import { emptyGroup, toDashboardInput, type AnalyticsCatalog, type Dashboard } from "@/lib/api/schemas/analytics"
import { dashboardPath } from "../shell/paths"
import { effectiveChart, toQuery, type ExplorerState } from "../model/explorer-state"
import { placeWidget, titleFor, withWidget } from "../model/widget-factory"

const NEW = "__new__"

interface Props {
  state: ExplorerState
  catalog: AnalyticsCatalog
  rows: number | null
}

function viz(state: ExplorerState, stacked: boolean): Record<string, unknown> {
  return stacked ? { stacked: true } : {}
}

/** "Save to dashboard…": adds the current exploration as a widget to an existing dashboard or a new one (owner only). */
export function SaveToDashboard({ state, catalog, rows }: Props) {
  const router = useRouter()
  const { authenticated } = useAuth()
  const list = useDashboards()
  const update = useUpdateDashboard()
  const create = useCreateDashboard()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<string>("")
  const [title, setTitle] = useState("")
  const [name, setName] = useState("")
  const dashboards = list.data ?? []
  const chosen = target || defaultTarget(dashboards)
  const busy = update.isPending || create.isPending

  const save = (spec: Parameters<typeof placeWidget>[1]): Promise<Dashboard> =>
    chosen === NEW
      ? create.mutateAsync({ name: name.trim() || spec.title, global_filter: emptyGroup(), widgets: [placeWidget([], spec)] })
      : update.mutateAsync({ id: chosen, input: toDashboardInput(addTo(dashboards.find((d) => d.id === chosen), spec)) })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const type = effectiveChart(state, catalog, rows)
    const spec = { type, title: title.trim() || titleFor(state, catalog), query: toQuery(state), viz: viz(state, state.stacked) }
    try {
      const saved = await save(spec)
      setOpen(false)
      toast.success(`Saved to ${saved.name}`, { action: { label: "Open", onClick: () => router.push(dashboardPath(saved)) } })
    } catch {
      toast.error("Could not save the widget. Check that you are signed in.")
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" disabled={!authenticated} title={signInHint(authenticated)} />}>
        <LayoutDashboard aria-hidden="true" /> Save to dashboard…
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="font-display">Save to dashboard</DialogTitle>
            <DialogDescription>The chart becomes a widget you can move and resize in edit mode.</DialogDescription>
          </DialogHeader>
          <label className="grid gap-1 text-sm">
            Widget title
            <Input value={title} placeholder={titleFor(state, catalog)} onChange={(e) => setTitle(e.target.value)} className="h-9 touch:h-11" />
          </label>
          <label className="grid gap-1 text-sm">
            Dashboard
            <NativeSelect className="w-full [&_select]:h-9 touch:[&_select]:h-11" value={chosen} onChange={(e) => setTarget(e.target.value)}>
              {dashboards.map((d) => (
                <NativeSelectOption key={d.id} value={d.id}>
                  {d.name}
                </NativeSelectOption>
              ))}
              <NativeSelectOption value={NEW}>New dashboard…</NativeSelectOption>
            </NativeSelect>
          </label>
          {chosen === NEW && (
            <label className="grid gap-1 text-sm">
              New dashboard name
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={titleFor(state, catalog)} className="h-9 touch:h-11" />
            </label>
          )}
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save widget"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const signInHint = (authenticated: boolean) => (authenticated ? undefined : "Sign in to save widgets")

function defaultTarget(dashboards: Dashboard[]): string {
  return dashboards.find((d) => d.is_default)?.id ?? dashboards[0]?.id ?? NEW
}

function addTo(dashboard: Dashboard | undefined, spec: Parameters<typeof placeWidget>[1]): Dashboard {
  if (!dashboard) throw new Error("Dashboard not found")
  return { ...dashboard, widgets: withWidget(dashboard.widgets, placeWidget(dashboard.widgets, spec)) }
}
