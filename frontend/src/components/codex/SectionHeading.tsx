import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

interface SectionHeadingProps {
  title: string
  eyebrow?: string
  description?: ReactNode
  actions?: ReactNode
  as?: "h2" | "h3"
  className?: string
}

/** Chapter-style heading: small-caps eyebrow, display title, hairline rule, optional actions. */
export function SectionHeading({ title, eyebrow, description, actions, as: Tag = "h2", className }: SectionHeadingProps) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-border pb-3", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
        <Tag className="font-display text-title leading-tight font-medium">{title}</Tag>
        {description && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}
