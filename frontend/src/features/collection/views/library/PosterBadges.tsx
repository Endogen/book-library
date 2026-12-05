import { BookOpen, FileText, PenLine } from "lucide-react"
import { Ribbon } from "@/components/codex/Ribbon"
import { rarityLabel } from "@/components/codex/RarityBadge"
import type { BookSummary } from "@/lib/api/schemas"
import { readingPercent } from "@/lib/reading-progress"
import { cn } from "@/lib/utils"

const GEMS = {
  uncommon: "linear-gradient(135deg, #7fc4a0, #2f6b4d)",
  rare: "linear-gradient(135deg, #9db9ee, #2f4f8f)",
  very_rare: "linear-gradient(135deg, #e48a99, #7a1f2d)",
  legendary: "linear-gradient(135deg, #fff1b8, #d8ae48 45%, #8f6a1a)",
} as const

/** A faceted gem in the corner of rare books. Common books get none, so rarity stays meaningful. */
export function RarityGem({ rarity, className }: { rarity: BookSummary["rarity"]; className?: string }) {
  if (!rarity || rarity === "common") return null
  return (
    <span
      role="img"
      aria-label={rarityLabel(rarity)}
      title={rarityLabel(rarity)}
      className={cn("block size-[18px] drop-shadow-[0_1px_2px_rgb(0_0_0/0.55)]", rarity === "legendary" && "drop-shadow-[0_0_6px_rgb(240_200_100/0.85)]", className)}
    >
      <span className="block size-full [clip-path:polygon(50%_0,100%_38%,50%_100%,0_38%)]" style={{ background: GEMS[rarity] }} />
    </span>
  )
}

/** Reading state as a bookmark hanging from the top edge. Read books stay quiet. */
export function StatusRibbon({ status, className }: { status: BookSummary["read_status"]; className?: string }) {
  if (status === "reading")
    return (
      <Ribbon tone="forest" length={38} title="Currently reading" className={className}>
        <BookOpen className="size-3" aria-hidden="true" />
      </Ribbon>
    )
  if (status === "unread") return <Ribbon tone="oxblood" length={30} title="Unread" className={className} />
  if (status === "abandoned") return <Ribbon tone="navy" length={26} title="Abandoned" className={cn("opacity-70", className)} />
  return null
}

/** A brass hairline along the foot of the cover of a book being read: how far in the bookmark is. */
export function ReadingHairline({ book }: { book: Pick<BookSummary, "read_status" | "current_page" | "page_count"> }) {
  const percent = book.read_status === "reading" ? readingPercent(book.current_page, book.page_count) : null
  if (percent === null) return null
  return (
    <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-black/45" role="img" aria-label={`${percent}% read`} title={`${percent}% read`} data-reading-progress="">
      <span className="block h-full bg-[#d8ae48]" style={{ width: `${percent}%` }} />
    </span>
  )
}

const CHIP = "flex size-[22px] items-center justify-center bg-black/65 text-[#f1dfae] shadow-[0_0_0_1px_rgb(255_255_255/0.12)] backdrop-blur-[2px]"

/** Collector marks along the foot of the cover: digital copy, signed, first edition. */
export function FlagChips({ book }: { book: Pick<BookSummary, "has_file" | "is_signed" | "is_first_edition"> }) {
  if (!book.has_file && !book.is_signed && !book.is_first_edition) return null
  return (
    <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex gap-1">
      {book.has_file && (
        <span className={CHIP} title="Digital copy" role="img" aria-label="Has a digital copy">
          <FileText className="size-3" aria-hidden="true" />
        </span>
      )}
      {book.is_signed && (
        <span className={CHIP} title="Signed" role="img" aria-label="Signed">
          <PenLine className="size-3" aria-hidden="true" />
        </span>
      )}
      {book.is_first_edition && (
        <span className={cn(CHIP, "font-display text-[0.625rem] font-bold")} title="First edition" role="img" aria-label="First edition">
          1st
        </span>
      )}
    </span>
  )
}
