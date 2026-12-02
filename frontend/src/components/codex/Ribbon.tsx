import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

const TONES = {
  oxblood: "from-[#8a2b38] to-[#5e1a24] text-[#fbf4e4]",
  forest: "from-[#2f5a45] to-[#1a3126] text-[#fbf4e4]",
  navy: "from-[#2c4570] to-[#172338] text-[#fbf4e4]",
  brass: "from-[#d4af5c] to-[#9a7a2e] text-[#1b1612]",
} as const

interface RibbonProps {
  tone?: keyof typeof TONES
  /** Short text or icon shown on the ribbon. Omit for a plain bookmark tail. */
  children?: ReactNode
  /** Length in px. */
  length?: number
  className?: string
  title?: string
}

/** Ribbon bookmark with a swallow-tail; hang it from the top edge of a card or cover. */
export function Ribbon({ tone = "oxblood", children, length = 40, className, title }: RibbonProps) {
  return (
    <span
      title={title}
      className={cn(
        "ribbon-shape relative inline-flex w-[18px] flex-col items-center justify-start bg-gradient-to-b pt-1.5 text-[0.625rem] font-semibold shadow-[inset_1px_0_0_rgb(255_255_255/0.2),inset_-1px_0_0_rgb(0_0_0/0.25)]",
        TONES[tone],
        className,
      )}
      style={{ height: length }}
    >
      {children}
    </span>
  )
}
