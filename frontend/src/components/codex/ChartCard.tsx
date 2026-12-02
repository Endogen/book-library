import type { ReactNode } from "react"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { PaperCard } from "./PaperCard"

export interface LegendItem {
  label: string
  /** CSS colour, normally `categorical(i)` from `@/lib/chart-tokens`. */
  color: string
  value?: ReactNode
}

/** Swatch legend. Swatches are squares (angular), with an outline so light colours stay visible. */
export function ChartLegend({ items, className }: { items: LegendItem[]; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-x-4 gap-y-1.5 text-xs", className)} aria-label="Legend">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 shrink-0 border border-foreground/25" style={{ background: item.color }} />
          <span className="text-muted-foreground">{item.label}</span>
          {item.value !== undefined && <span className="numeric font-medium">{item.value}</span>}
        </li>
      ))}
    </ul>
  )
}

export type ChartStatus = "ready" | "loading" | "error" | "empty"

interface ChartCardProps {
  title: string
  description?: ReactNode
  /** Buttons/menus top right (chart-type switcher, export, full screen). */
  actions?: ReactNode
  legend?: LegendItem[]
  status?: ChartStatus
  /** Shown for `status="error"`. */
  errorMessage?: string
  onRetry?: () => void
  /** Shown for `status="empty"`. */
  emptyMessage?: string
  /** Plot area height in px (keeps layout stable across loading/ready). */
  height?: number
  /**
   * Accessible data-table twin of the chart (a real `<table>`). Rendered in a collapsed
   * "View as table" disclosure: screen-reader and keyboard users get the numbers, not just marks.
   */
  table?: ReactNode
  footer?: ReactNode
  className?: string
  children?: ReactNode
}

function Body({ status, height, errorMessage, onRetry, emptyMessage, children }: Pick<ChartCardProps, "status" | "height" | "errorMessage" | "onRetry" | "emptyMessage" | "children">) {
  const style = { minHeight: height }
  if (status === "loading") return <Skeleton aria-hidden="true" className="w-full" style={{ height }} />
  if (status === "error")
    return (
      <div role="alert" className="flex flex-col items-center justify-center gap-2 text-center text-sm" style={style}>
        <p className="text-destructive">{errorMessage ?? "This chart could not be loaded."}</p>
        {onRetry && (
          <button type="button" onClick={onRetry} className="touch:min-h-11 px-2 text-xs font-medium text-brass-text underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            Try again
          </button>
        )}
      </div>
    )
  if (status === "empty")
    return (
      <div role="status" className="flex items-center justify-center text-center text-sm text-muted-foreground" style={style}>
        {emptyMessage ?? "Nothing to show for this selection."}
      </div>
    )
  return <div style={style}>{children}</div>
}

function TableTwin({ children }: { children: ReactNode }) {
  return (
    <details className="group border-t border-border pt-2 text-xs">
      <summary className="cursor-pointer py-1 text-muted-foreground select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11">View as table</summary>
      <div className="mt-2 max-h-64 overflow-auto">{children}</div>
    </details>
  )
}

/** Legend + table twin: only meaningful once there is data. */
function Extras({ legend, table }: Pick<ChartCardProps, "legend" | "table">) {
  return (
    <>
      {legend && legend.length > 0 && <ChartLegend items={legend} />}
      {table && <TableTwin>{table}</TableTwin>}
    </>
  )
}

/** The frame every analytics widget lives in: title, actions, plot area with all four states, legend, table twin. */
export function ChartCard({ title, description, actions, legend, status = "ready", errorMessage, onRetry, emptyMessage, height = 240, table, footer, className, children }: ChartCardProps) {
  return (
    <PaperCard padding="none" corners={["tr"]} size={12} className={cn("h-full", className)}>
      <figure className="flex h-full flex-col gap-3 p-4" aria-busy={status === "loading"} aria-label={title}>
        <figcaption className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-base leading-snug font-medium">{title}</h3>
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
        </figcaption>
        <Body status={status} height={height} errorMessage={errorMessage} onRetry={onRetry} emptyMessage={emptyMessage}>
          {children}
        </Body>
        {status === "ready" && <Extras legend={legend} table={table} />}
        {footer && <div className="mt-auto border-t border-border pt-2 text-xs text-muted-foreground">{footer}</div>}
      </figure>
    </PaperCard>
  )
}
