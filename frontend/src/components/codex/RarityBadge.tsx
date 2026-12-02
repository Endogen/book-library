import { Badge } from "@/components/ui/badge"
import type { Rarity } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"

const RARITY = {
  common: { label: "Common", variant: "outline", glyph: "◇" },
  uncommon: { label: "Uncommon", variant: "forest", glyph: "◆" },
  rare: { label: "Rare", variant: "navy", glyph: "◆◆" },
  very_rare: { label: "Very rare", variant: "oxblood", glyph: "◆◆◆" },
  legendary: { label: "Legendary", variant: "brass", glyph: "✦" },
} as const satisfies Record<Rarity, { label: string; variant: "outline" | "forest" | "navy" | "oxblood" | "brass"; glyph: string }>

export const rarityLabel = (r: Rarity) => RARITY[r].label

export function RarityBadge({ rarity, className, showGlyph = true }: { rarity: Rarity; className?: string; showGlyph?: boolean }) {
  const { label, variant, glyph } = RARITY[rarity]
  return (
    <Badge
      variant={variant}
      className={cn(rarity === "legendary" && "shadow-[0_0_0_1px_rgb(176_141_60/0.25),0_0_14px_-2px_rgb(176_141_60/0.55)]", className)}
      data-rarity={rarity}
    >
      {showGlyph && (
        <span aria-hidden="true" className="text-[0.55rem] tracking-normal">
          {glyph}
        </span>
      )}
      {label}
    </Badge>
  )
}
