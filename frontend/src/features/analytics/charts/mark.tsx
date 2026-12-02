"use client"

import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { markProps, type ChartInteraction, type TipContent, type TipHelpers } from "./kit"

export type { TipHelpers }

interface MarkGroupProps {
  row: number
  label: string
  interaction?: ChartInteraction
  tabbable?: boolean
  helpers: TipHelpers
  content: TipContent
  children: ReactNode
  className?: string
}

/** An SVG `<g>` that is a focusable, clickable mark with a hover/focus tooltip. */
export function MarkGroup({ row, label, interaction, tabbable, helpers, content, children, className }: MarkGroupProps) {
  const props = markProps(row, label, interaction, tabbable)
  const { className: markClass, ...rest } = props as ReturnType<typeof markProps> & { className?: string }
  return (
    <g
      {...rest}
      onPointerMove={(e) => helpers.show(e, content)}
      onPointerLeave={helpers.hide}
      onFocus={(e) => helpers.show({ clientX: 0, clientY: 0, currentTarget: e.currentTarget }, content)}
      onBlur={helpers.hide}
      className={cn(markClass, row < 0 && "cursor-default", className)}
    >
      {children}
    </g>
  )
}
