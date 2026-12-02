"use client"

import { cn } from "@/lib/utils"
import { GROUP_LABELS, GROUP_MODES, type GroupMode } from "./grouping"

interface GroupControlProps {
  value: GroupMode
  onChange: (mode: GroupMode) => void
  /** Subset of modes this view offers. */
  modes?: readonly GroupMode[]
  label?: string
  className?: string
}

/** "Group by" chips shared by the shelf and the library rails. A radiogroup, arrow keys included. */
export function GroupControl({ value, onChange, modes = GROUP_MODES, label = "Group by", className }: GroupControlProps) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5", className)}>
      <span id="group-control-label" className="eyebrow">
        {label}
      </span>
      <div role="radiogroup" aria-labelledby="group-control-label" className="inline-flex flex-wrap border border-input bg-muted p-0.5">
        {modes.map((mode) => {
          const checked = mode === value
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              onClick={() => onChange(mode)}
              onKeyDown={(e) => {
                const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
                if (!dir) return
                e.preventDefault()
                const next = modes[(modes.indexOf(mode) + dir + modes.length) % modes.length]
                onChange(next)
                const sibling = e.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role=radio]")[modes.indexOf(next)]
                sibling?.focus()
              }}
              className={cn(
                "inline-flex h-7 items-center px-2.5 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring touch:h-11 touch:px-3",
                checked && "bg-card text-foreground shadow-paper",
              )}
            >
              {GROUP_LABELS[mode]}
            </button>
          )
        })}
      </div>
    </div>
  )
}
