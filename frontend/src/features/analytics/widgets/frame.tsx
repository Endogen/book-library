"use client"

import { CircleCheck, RefreshCw, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { ChartLegend, type LegendItem } from "@/components/codex"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { QueryProblem } from "../model/query-error"

export type FrameState = "ready" | "loading" | "error" | "empty" | "clear"

export interface FrameProps {
  title: string
  description?: string | null
  state: FrameState
  problem?: QueryProblem | null
  onRetry?: () => void
  emptyMessage?: string
  /** Shown instead of the chart when there is nothing wrong to report (Library Health). */
  clearMessage?: string
  /** A newer result is loading while the previous one stays on screen. */
  refreshing?: boolean
  actions?: ReactNode
  legend?: LegendItem[]
  footer?: ReactNode
  selected?: boolean
  /** Fills the body without padding (tables). */
  flush?: boolean
  className?: string
  /** Stagger index of the enter animation. */
  order?: number
  children: ReactNode
}

const BARS = [46, 72, 58, 88, 64, 40, 76]

export function ChartSkeleton() {
  return (
    <div className="flex h-full min-h-16 items-end gap-2 px-1 pb-1" aria-hidden="true">
      {BARS.map((h, i) => (
        <span key={i} className="flex-1 animate-pulse bg-muted" style={{ height: `${h}%`, animationDelay: `${i * 90}ms` }} />
      ))}
    </div>
  )
}

function Message({ icon, title, children, tone }: { icon: ReactNode; title: string; children?: ReactNode; tone?: "good" | "bad" }) {
  return (
    <div role={tone === "bad" ? "alert" : "status"} className="flex h-full min-h-20 flex-col items-center justify-center gap-1.5 px-3 py-4 text-center">
      <span className={cn("text-muted-foreground", tone === "good" && "text-success", tone === "bad" && "text-oxblood")}>{icon}</span>
      <p className="font-display text-sm font-medium">{title}</p>
      {children && <p className="max-w-xs text-xs text-muted-foreground">{children}</p>}
    </div>
  )
}

type BodyProps = Pick<FrameProps, "state" | "problem" | "onRetry" | "emptyMessage" | "clearMessage" | "children">

const BODIES: Record<Exclude<FrameState, "ready">, (p: BodyProps) => ReactNode> = {
  loading: () => <ChartSkeleton />,
  clear: (p) => (
    <Message icon={<CircleCheck className="size-6" aria-hidden="true" />} title="All clear" tone="good">
      {p.clearMessage ?? "Nothing to fix here."}
    </Message>
  ),
  empty: (p) => (
    <Message icon={<span aria-hidden="true" className="block h-px w-8 bg-rule-strong" />} title={p.emptyMessage ?? "No data for this selection"}>
      Try a wider date range or fewer filters.
    </Message>
  ),
  error: (p) => (
    <Message icon={<TriangleAlert className="size-5" aria-hidden="true" />} title={p.problem?.title ?? "Could not load this chart"} tone="bad">
      {p.problem?.hint}
      {p.problem?.retryable !== false && p.onRetry && (
        <Button variant="outline" size="sm" className="mt-2" onClick={p.onRetry}>
          <RefreshCw aria-hidden="true" /> Retry
        </Button>
      )}
    </Message>
  ),
}

function Body(props: BodyProps) {
  return props.state === "ready" ? <>{props.children}</> : <>{BODIES[props.state](props)}</>
}

function Header({ title, description, actions }: Pick<FrameProps, "title" | "description" | "actions">) {
  return (
    <header className="flex min-h-9 items-start justify-between gap-2 px-3 pt-2.5">
      <h2 className="min-w-0 truncate font-display text-[0.9375rem] leading-tight font-medium" title={description ?? title}>
        {title}
      </h2>
      <div className="-mt-1 -mr-1.5 flex shrink-0 items-center">{actions}</div>
    </header>
  )
}

function Trailer({ legend, footer }: Pick<FrameProps, "legend" | "footer">) {
  return (
    <>
      {legend && legend.length > 1 && <ChartLegend items={legend} className="px-3 pb-2" />}
      {footer && <footer className="border-t border-border px-3 py-1.5 text-[0.6875rem] text-muted-foreground">{footer}</footer>}
    </>
  )
}

/** Card chrome around every widget: title, actions, legend and the loading / error / empty / all-clear states. */
export function WidgetFrame(props: FrameProps) {
  const { title, description, state, actions, refreshing, selected, flush, className, order } = props
  return (
    <section
      aria-label={title}
      aria-busy={state === "loading" || refreshing || undefined}
      data-state={state}
      data-selected={selected ? "true" : undefined}
      style={{ ["--i" as string]: order ?? 0 }}
      className={cn("@container relative flex h-full min-h-0 flex-col border border-border bg-card shadow-paper data-[selected=true]:border-brass", className)}
    >
      {refreshing && <span aria-hidden="true" className="absolute inset-x-0 top-0 z-10 h-0.5 animate-pulse bg-brass" />}
      <Header title={title} description={description} actions={actions} />
      <div className={cn("min-h-0 flex-1 overflow-clip", flush ? "pt-1" : "px-3 pt-1 pb-3")}>
        <Body {...props}>{props.children}</Body>
      </div>
      {state === "ready" && <Trailer legend={props.legend} footer={props.footer} />}
    </section>
  )
}
