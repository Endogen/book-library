import type { ElementType, ReactNode } from "react"
import { cn } from "@/lib/utils"
import { Chamfer, type Corner } from "./Chamfer"

interface PaperCardProps {
  children: ReactNode
  as?: ElementType
  className?: string
  /** Padding preset for the inner sheet. */
  padding?: "none" | "sm" | "md" | "lg"
  corners?: readonly Corner[]
  size?: number
  tone?: "raised" | "plain" | "sunken"
  /** Lift on hover/focus-within (for clickable cards). */
  interactive?: boolean
  frame?: "rule" | "brass" | "none"
}

const PADDING = { none: "", sm: "p-3", md: "p-5", lg: "p-7" } as const

/** The default content surface: a sheet of paper with a cut corner. */
export function PaperCard({ children, as, className, padding = "md", corners = ["tr"], size = 14, tone = "raised", interactive = false, frame = "rule" }: PaperCardProps) {
  return (
    <Chamfer
      as={as}
      corners={corners}
      size={size}
      tone={tone}
      frame={frame}
      className={cn(interactive && "transition-transform duration-200 ease-[var(--ease-paper)] focus-within:-translate-y-0.5 hover:-translate-y-0.5", className)}
      innerClassName={cn(PADDING[padding])}
    >
      {children}
    </Chamfer>
  )
}
