"use client"

import { useId, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { GROUP_LABELS, GROUP_MODES, type GroupMode } from "./grouping"

export interface Choice<T extends string> {
  value: T
  label: ReactNode
  /** Accessible name when the label is an icon. */
  title?: string
}

interface ChoiceControlProps<T extends string> {
  value: T
  onChange: (value: T) => void
  options: readonly Choice<T>[]
  label: string
  className?: string
  /** Hide the visible label on narrow screens (it stays as the group name). */
  compact?: boolean
}

/** A small segmented radiogroup used for the per-view options (grouping, layout, density). Arrow keys move and select. */
export function ChoiceControl<T extends string>({ value, onChange, options, label, className, compact }: ChoiceControlProps<T>) {
  const labelId = useId()
  const move = (from: number, dir: 1 | -1, group: HTMLElement | null) => {
    const next = options[(from + dir + options.length) % options.length]
    onChange(next.value)
    group?.querySelectorAll<HTMLElement>("[role=radio]")[options.indexOf(next)]?.focus()
  }
  return (
    <div className={cn("flex items-center gap-x-2.5", className)}>
      <span id={labelId} className={cn("eyebrow", compact && "sr-only sm:not-sr-only")}>
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className="inline-flex border border-input bg-muted p-0.5">
        {options.map((option, index) => {
          const checked = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={option.title}
              title={option.title}
              tabIndex={checked ? 0 : -1}
              onClick={() => onChange(option.value)}
              onKeyDown={(e) => {
                const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
                if (!dir) return
                e.preventDefault()
                move(index, dir, e.currentTarget.parentElement)
              }}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring touch:h-11 touch:px-3.5",
                checked && "bg-card text-foreground shadow-paper",
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

const GROUP_OPTIONS: Choice<GroupMode>[] = GROUP_MODES.map((mode) => ({ value: mode, label: GROUP_LABELS[mode] }))

/** "Shelve by" / "Group by" chips shared by the bookcase (any grouping) and the rails. */
export function GroupControl({
  value,
  onChange,
  modes = GROUP_MODES,
  label = "Group by",
  className,
}: {
  value: GroupMode
  onChange: (mode: GroupMode) => void
  modes?: readonly GroupMode[]
  label?: string
  className?: string
}) {
  return <ChoiceControl value={value} onChange={onChange} options={GROUP_OPTIONS.filter((o) => modes.includes(o.value))} label={label} className={className} />
}

/** Horizontally scrolling row for a view's option controls, so phones never wrap them into a tall block. */
export function OptionsBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div role="toolbar" aria-label="View options" className={cn("scroll-x-hidden -mx-4 mb-5 flex items-center gap-x-6 gap-y-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0", className)}>
      {children}
    </div>
  )
}
