import type { CSSProperties, ElementType, ReactNode } from "react"
import { cn } from "@/lib/utils"

export type Corner = "tl" | "tr" | "br" | "bl"

/** Static class names so Tailwind can see every variant. */
const CORNER_CLASS: Record<Corner, string> = {
  tl: "chamfer-tl",
  tr: "chamfer-tr",
  br: "chamfer-br",
  bl: "chamfer-bl",
}

const TONE = {
  raised: "bg-card",
  plain: "bg-background",
  sunken: "bg-muted",
  popover: "bg-popover",
} as const

interface ChamferProps {
  children?: ReactNode
  /** Corners to cut. Default: top-right. */
  corners?: readonly Corner[]
  /** Cut size in px. Default 14. */
  size?: number
  tone?: keyof typeof TONE
  /** Hairline frame colour: "rule" (default) | "brass" | "none". */
  frame?: "rule" | "brass" | "none"
  /** Layered paper shadow that follows the cut outline. */
  shadow?: "none" | "paper" | "lifted"
  as?: ElementType
  className?: string
  innerClassName?: string
  style?: CSSProperties
}

const FRAME = { rule: "bg-rule-strong", brass: "bg-brass", none: "bg-transparent" } as const
const SHADOW = { none: "", paper: "paper-drop", lifted: "paper-drop-lifted" } as const

/**
 * A cut-corner panel with a true 1px hairline along the diagonals (outer + inner
 * clip-path) and a drop-shadow that follows the clipped shape.
 */
export function Chamfer({
  children,
  corners = ["tr"],
  size = 14,
  tone = "raised",
  frame = "rule",
  shadow = "paper",
  as: Tag = "div",
  className,
  innerClassName,
  style,
}: ChamferProps) {
  const cornerClasses = corners.map((c) => CORNER_CLASS[c])
  const pad = frame === "none" ? "p-0" : "p-px"
  return (
    <Tag className={cn("relative", SHADOW[shadow], className)} style={{ ["--chamfer" as string]: `${size}px`, ...style }}>
      <div className={cn("chamfer size-full", FRAME[frame], pad, ...cornerClasses)}>
        <div className={cn("chamfer-inner size-full", TONE[tone], ...cornerClasses, innerClassName)}>{children}</div>
      </div>
    </Tag>
  )
}
