import type { ReactNode } from "react"

/** Title block shared by the analytics tool pages (Health, Insights, Goals). */
export function PageHeader({ eyebrow = "Tool", title, description, actions }: { eyebrow?: string; title: string; description: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="eyebrow mb-1">{eyebrow}</p>
        <h1 className="font-display text-headline leading-tight font-medium">{title}</h1>
        <p className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function PageSkeleton({ label }: { label: string }) {
  return <div className="h-96 animate-pulse bg-muted/50" aria-busy="true" aria-label={label} />
}
