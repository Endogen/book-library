import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { Chamfer } from "./Chamfer"

interface StatTileProps {
  label: string
  value: ReactNode
  hint?: ReactNode
  icon?: ReactNode
  /** Signed change shown in forest (up) or oxblood (down). */
  delta?: { value: string; direction: "up" | "down" | "flat" }
  className?: string
}

const DELTA_TONE = { up: "text-success", down: "text-oxblood", flat: "text-muted-foreground" } as const
const DELTA_GLYPH = { up: "▲", down: "▼", flat: "■" } as const

export function StatTile({ label, value, hint, icon, delta, className }: StatTileProps) {
  return (
    <Chamfer corners={["br"]} size={12} className={className} innerClassName="flex flex-col gap-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="eyebrow">{label}</p>
        {icon && <span className="text-brass-text [&_svg]:size-4">{icon}</span>}
      </div>
      <p className="numeric font-display text-4xl leading-none font-medium tracking-tight">{value}</p>
      {(hint || delta) && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          {delta && (
            <span className={cn("numeric inline-flex items-center gap-1 font-semibold", DELTA_TONE[delta.direction])}>
              <span aria-hidden="true" className="text-[0.55rem]">
                {DELTA_GLYPH[delta.direction]}
              </span>
              {delta.value}
            </span>
          )}
          {hint}
        </p>
      )}
    </Chamfer>
  )
}
