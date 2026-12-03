import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

interface EmptyStateProps {
  title: string
  description?: ReactNode
  action?: ReactNode
  /** Replace the default stack-of-books drawing. */
  illustration?: ReactNode
  className?: string
  role?: "status" | "alert"
  /** Heading level of the title: 2 inside a page that has its own h1, 1 when the empty state IS the page (404, error). */
  level?: 1 | 2
}

/** Hand-ruled stack of books: three slabs and a ribbon. */
function BookStack() {
  return (
    <svg viewBox="0 0 120 96" className="h-24 w-30 text-rule-strong" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
      <path d="M14 84h92M18 84V66h84v18" />
      <path d="M26 66V48h68v18" />
      <path d="M22 48V32h76v16" />
      <path d="M30 66v18M36 66v18M26 48v18M32 48v18M28 32v16M34 32v16" strokeOpacity=".55" />
      <path d="M86 32V14l6 5 6-5v18" stroke="var(--oxblood)" fill="color-mix(in oklab, var(--oxblood) 25%, transparent)" />
    </svg>
  )
}

export function EmptyState({ title, description, action, illustration, className, role = "status", level = 2 }: EmptyStateProps) {
  const Heading = level === 1 ? "h1" : "h2"
  return (
    <div role={role} className={cn("mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-14 text-center", className)}>
      {illustration ?? <BookStack />}
      <Heading className="font-display text-title font-medium">{title}</Heading>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  )
}
