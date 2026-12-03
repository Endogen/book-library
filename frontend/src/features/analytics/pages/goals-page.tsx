"use client"

import { CircleCheck, CircleDashed, Target, TrendingDown, TrendingUp, TriangleAlert, type LucideIcon } from "lucide-react"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { EmptyState } from "@/components/codex/EmptyState"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useHydrated } from "@/hooks/use-hydrated"
import { useGoals, useSaveGoals } from "@/lib/api/analytics"
import { useAuth } from "@/lib/api/hooks"
import type { GoalProgress, GoalStatus, Goals } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { formatShare } from "../model/format"
import { draftOf, goalFigure, hasAnyGoal, paceText, projectionText, ringFraction, STATUS_LABEL, STATUS_TONE, toGoalsInput, type GoalDraft, type GoalKey } from "../model/goals"
import { useFormatOptions } from "../shell/use-format-options"
import { PageHeader, PageSkeleton } from "./page-header"

const TONE: Record<(typeof STATUS_TONE)[GoalStatus], string> = { good: "text-success", neutral: "text-muted-foreground", warn: "text-brass-text", bad: "text-oxblood" }
const STATUS_ICON: Record<GoalStatus, LucideIcon> = { done: CircleCheck, ahead: TrendingUp, on_track: TrendingUp, behind: TrendingDown, missed: TriangleAlert, upcoming: CircleDashed }

interface GoalMeta {
  key: GoalKey
  title: string
  unit: string
  money: boolean
}

const GOALS: GoalMeta[] = [
  { key: "reading", title: "Books to read", unit: "books", money: false },
  { key: "buying_count", title: "Books to buy", unit: "books", money: false },
  { key: "buying_spend", title: "Buying budget", unit: "spent", money: true },
]

const R = 52
const C = 2 * Math.PI * R

/** Progress ring. The centre figure and the status word carry the meaning, the stroke colour only echoes it. */
function Ring({ progress, tone, locale }: { progress: GoalProgress; tone: string; locale?: string }) {
  const filled = C * ringFraction(progress)
  const marker = Math.min(1, Math.max(0, progress.expected_by_now / progress.target))
  const a = 2 * Math.PI * marker - Math.PI / 2
  return (
    <svg viewBox="0 0 128 128" className="size-36 shrink-0" aria-hidden="true">
      <circle cx="64" cy="64" r={R} fill="none" strokeWidth="11" className="stroke-border" />
      <circle cx="64" cy="64" r={R} fill="none" strokeWidth="11" strokeDasharray={`${filled} ${C}`} transform="rotate(-90 64 64)" className={cn("a-gauge stroke-current", tone)} />
      <line x1={64 + (R - 9) * Math.cos(a)} y1={64 + (R - 9) * Math.sin(a)} x2={64 + (R + 9) * Math.cos(a)} y2={64 + (R + 9) * Math.sin(a)} strokeWidth="2" className="stroke-foreground" />
      <text x="64" y="68" textAnchor="middle" className="fill-foreground font-display text-[26px] font-medium" style={{ fontVariantNumeric: "tabular-nums" }}>
        {formatShare(progress.pct, locale, 0)}
      </text>
    </svg>
  )
}

function GoalCard({ meta, progress }: { meta: GoalMeta; progress: GoalProgress }) {
  const tone = TONE[STATUS_TONE[progress.status]]
  const Icon = STATUS_ICON[progress.status]
  const format = useFormatOptions()
  const show = (n: number) => goalFigure(n, meta.money, format)
  return (
    <article className="a-widget flex flex-wrap items-center gap-4 border border-border bg-card p-4" aria-label={`${meta.title}: ${STATUS_LABEL[progress.status]}`}>
      <Ring progress={progress} tone={tone} locale={format.locale} />
      <div className="min-w-0 flex-1 basis-48 space-y-1.5">
        <h2 className="font-display text-title leading-tight font-medium">{meta.title}</h2>
        <p className="numeric text-sm">
          <span className="text-lg font-medium">{show(progress.done)}</span> of {show(progress.target)}
        </p>
        <p className={cn("flex items-center gap-1.5 text-sm font-medium", tone)}>
          <Icon className="size-4" aria-hidden="true" /> {STATUS_LABEL[progress.status]}
        </p>
        <p className="text-sm text-muted-foreground">{meta.money ? projectionMoney(progress, show) : projectionText(progress, meta.unit)}</p>
        {progress.status !== "done" && <p className="text-xs text-muted-foreground">{meta.money ? "Marker shows where a steady pace would be today." : paceText(progress)}</p>}
      </div>
    </article>
  )
}

function projectionMoney(p: GoalProgress, show: (n: number) => string): string {
  if (p.status === "done") return "Budget reached."
  if (p.projected === null) return "Too early in the year to project spending."
  return `At this pace you will spend about ${show(p.projected)} against a budget of ${show(p.target)}.`
}

function Field({ id, label, hint, value, onChange, inputMode }: { id: string; label: string; hint: string; value: string; onChange: (v: string) => void; inputMode: "numeric" | "decimal" }) {
  return (
    <label htmlFor={id} className="grid gap-1 text-sm">
      {label}
      <Input id={id} value={value} inputMode={inputMode} placeholder="No goal" onChange={(e) => onChange(e.target.value)} className="h-9 touch:h-11" />
      <span className="text-xs text-muted-foreground">{hint}</span>
    </label>
  )
}

function EditGoals({ goals, label }: { goals: Goals; label: string }) {
  const save = useSaveGoals()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<GoalDraft>(draftOf(goals))
  const input = toGoalsInput(draft)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!input) return
    try {
      await save.mutateAsync(input)
      setOpen(false)
      toast.success("Goals saved")
    } catch {
      toast.error("Could not save goals. Check that you are signed in.")
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setDraft(draftOf(goals))
        setOpen(o)
      }}
    >
      <DialogTrigger render={<Button size="sm" />}>
        <Target aria-hidden="true" /> {label}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="font-display">Goals for {goals.year}</DialogTitle>
            <DialogDescription>Leave a field empty to have no goal for it.</DialogDescription>
          </DialogHeader>
          <Field id="goal-read" label="Books to read" hint="Whole books finished this year." value={draft.reading} inputMode="numeric" onChange={(reading) => setDraft((d) => ({ ...d, reading }))} />
          <Field id="goal-buy" label="Books to buy" hint="Whole books added this year." value={draft.buying} inputMode="numeric" onChange={(buying) => setDraft((d) => ({ ...d, buying }))} />
          <Field id="goal-budget" label="Buying budget" hint="Total spend this year." value={draft.budget} inputMode="decimal" onChange={(budget) => setDraft((d) => ({ ...d, budget }))} />
          {!input && (
            <p role="alert" className="text-sm text-oxblood">
              Use whole numbers above zero (the budget may have decimals).
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={!input || save.isPending}>
              {save.isPending ? "Saving…" : "Save goals"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function GoalList({ goals }: { goals: Goals }) {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {GOALS.map((m) => {
        const progress = goals[m.key]
        return progress ? <GoalCard key={m.key} meta={m} progress={progress} /> : null
      })}
    </div>
  )
}

function GoalsBody({ goals, owner }: { goals: Goals; owner: boolean }) {
  if (hasAnyGoal(goals)) return <GoalList goals={goals} />
  return (
    <EmptyState
      title={`No goals for ${goals.year} yet`}
      description={owner ? "Set a reading or buying target and this page will show how the year is going, and where it is heading." : "The owner has not set a goal for this year."}
      action={owner ? <EditGoals goals={goals} label="Set a goal" /> : undefined}
    />
  )
}

/** `/analytics/goals`: this year's reading and buying targets as rings with a projection; the owner edits them. */
export function GoalsPage() {
  const hydrated = useHydrated()
  const goals = useGoals()
  const { authenticated } = useAuth()
  const data = hydrated ? goals.data : undefined
  return (
    <div className="space-y-5">
      <PageHeader title="Goals" description="How this year is going against your reading and buying targets. The tick on each ring marks where a steady pace would be today." actions={data && authenticated && hasAnyGoal(data) ? <EditGoals goals={data} label="Edit goals" /> : undefined} />
      {data ? <GoalsBody goals={data} owner={authenticated} /> : hydrated && goals.isError ? <EmptyState role="alert" title="Goals are unavailable" description="They did not load. Reload to try again." /> : <PageSkeleton label="Loading goals" />}
    </div>
  )
}
