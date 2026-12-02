import { cn } from "@/lib/utils"
import { clothFor, shade, titleScale } from "@/lib/book-visuals"
import type { BookSummary } from "@/lib/api/schemas"

type CoverBook = Pick<BookSummary, "title" | "authors" | "spine_color">

/** Chamfered rectangle path (viewBox 200x300) inset by `inset`, corners cut by `cut`. */
function framePoints(inset: number, cut: number): string {
  const [l, t, r, b] = [inset, inset, 200 - inset, 300 - inset]
  return `${l + cut},${t} ${r - cut},${t} ${r},${t + cut} ${r},${b - cut} ${r - cut},${b} ${l + cut},${b} ${l},${b - cut} ${l},${t + cut}`
}

function Ornament({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 60 8" className="h-[3.2cqw] w-[20cqw]" aria-hidden="true" fill="none" stroke={color} strokeWidth="0.8">
      <path d="M0 4h22M38 4h22" />
      <path d="M30 0.5 33.5 4 30 7.5 26.5 4Z" fill={color} />
    </svg>
  )
}

/**
 * Typographic fallback cover: bookcloth with a foil-stamped, chamfered double frame.
 * Sizes itself with container-query units, so it scales from thumbnail to hero.
 */
export function GeneratedCover({ book, className }: { book: CoverBook; className?: string }) {
  const cloth = clothFor(book)
  const foilStroke = cloth.light ? "#5b4210" : "#e1c37a"
  const author = book.authors.join(" · ")
  return (
    <div
      className={cn("@container relative size-full overflow-hidden", className)}
      style={{
        containerType: "inline-size",
        background: `linear-gradient(135deg, ${shade(cloth.base, 0.14)} 0%, ${cloth.base} 42%, ${cloth.deep} 100%)`,
      }}
    >
      <div className="cloth absolute inset-0 opacity-90" />
      <svg viewBox="0 0 200 300" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
        <polygon points={framePoints(11, 9)} fill="none" stroke={foilStroke} strokeWidth="1.2" vectorEffect="non-scaling-stroke" opacity="0.85" />
        <polygon points={framePoints(15, 6)} fill="none" stroke={foilStroke} strokeWidth="0.6" vectorEffect="non-scaling-stroke" opacity="0.55" />
      </svg>
      <div className="absolute inset-[13cqw] flex flex-col items-center justify-between text-center">
        <Ornament color={foilStroke} />
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[3cqw] px-[2cqw]">
          <h3
            className={cn("font-display leading-[1.08] font-medium tracking-tight [overflow-wrap:anywhere] [text-wrap:balance]", !cloth.light && "foil")}
            style={{ fontSize: `${titleScale(book.title)}cqw`, color: cloth.light ? "#1b1612" : undefined, display: "-webkit-box", WebkitLineClamp: 5, WebkitBoxOrient: "vertical", overflow: "hidden" }}
          >
            {book.title}
          </h3>
          {author && (
            <p
              className="small-caps line-clamp-2 font-sans font-semibold"
              style={{ fontSize: "6.2cqw", color: cloth.light ? "#3b2f14" : "#e8d3a0", letterSpacing: "0.14em" }}
            >
              {author}
            </p>
          )}
        </div>
        <Ornament color={foilStroke} />
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[5cqw] bg-[linear-gradient(90deg,rgb(0_0_0/0.4),rgb(255_255_255/0.12)_55%,transparent)]" />
    </div>
  )
}
