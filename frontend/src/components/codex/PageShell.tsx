import type { ElementType, ReactNode } from "react"
import { cn } from "@/lib/utils"

interface PageShellProps {
  children: ReactNode
  /** "prose" 768px, "default" 1280px, "wide" 1680px, "full" no cap. */
  width?: "prose" | "default" | "wide" | "full"
  as?: ElementType
  className?: string
}

const WIDTH = { prose: "max-w-3xl", default: "max-w-7xl", wide: "max-w-[1680px]", full: "max-w-none" } as const

/** Page container: consistent gutters and width caps. The layout adds room for the mobile bottom nav. */
export function PageShell({ children, width = "default", as: Tag = "div", className }: PageShellProps) {
  return <Tag className={cn("mx-auto w-full px-4 pt-6 pb-10 sm:px-6 lg:px-8", WIDTH[width], className)}>{children}</Tag>
}

interface PageHeaderProps {
  title: string
  eyebrow?: string
  description?: ReactNode
  actions?: ReactNode
  className?: string
}

/** Title block with the double rule of a ledger page. */
export function PageHeader({ title, eyebrow, description, actions, className }: PageHeaderProps) {
  return (
    <header className={cn("mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b-[3px] border-double border-rule-strong pb-4", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="font-display text-headline font-medium">{title}</h1>
        {description && <p className="mt-2 max-w-prose text-sm text-muted-foreground sm:text-base">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
