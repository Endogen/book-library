import { clothFor, imageSrc, shade, spineMetrics } from "@/lib/book-visuals"
import type { BookSummary } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"

export type SpineBook = Pick<BookSummary, "title" | "authors" | "spine_color" | "spine_image_id" | "dimensions" | "page_count">

interface SpineProps {
  book: SpineBook
  /** Pixels per millimetre; drives width (thickness) and height. Default 1.6. */
  scale?: number
  className?: string
  style?: React.CSSProperties
}

/**
 * A book seen spine-on. Uses the uploaded spine image when present, otherwise a
 * foil-stamped typographic spine (title running down, brass bands, author at the foot).
 */
export function Spine({ book, scale = 1.6, className, style }: SpineProps) {
  const { width, height } = spineMetrics(book, scale)
  const cloth = clothFor(book)
  const foil = cloth.light ? "#3b2f14" : "#e1c37a"
  const base: React.CSSProperties = { width, height, ...style }
  if (book.spine_image_id) {
    return (
      <div className={cn("relative shrink-0 overflow-hidden", className)} style={base} role="img" aria-label={`Spine of ${book.title}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- backend image route */}
        <img src={imageSrc(book.spine_image_id, 240)} alt="" className="size-full object-cover" draggable={false} />
        <SpineLighting />
      </div>
    )
  }
  return (
    <div
      className={cn("relative shrink-0 overflow-hidden", className)}
      style={{ ...base, background: `linear-gradient(90deg, ${shade(cloth.base, 0.1)}, ${cloth.base} 35%, ${cloth.deep})` }}
      role="img"
      aria-label={`Spine of ${book.title}`}
    >
      <div className="cloth absolute inset-0" />
      <div className="absolute inset-x-[12%] top-[5%] h-px" style={{ background: foil }} />
      <div className="absolute inset-x-[12%] top-[5%] mt-[3px] h-px opacity-60" style={{ background: foil }} />
      <div className="absolute inset-x-[12%] bottom-[5%] h-px" style={{ background: foil }} />
      <div className="absolute inset-x-[12%] bottom-[5%] mb-[3px] h-px opacity-60" style={{ background: foil }} />
      <div className="absolute inset-x-0 top-[9%] bottom-[9%] flex items-center justify-center gap-[0.9em] overflow-hidden px-[8%] [writing-mode:vertical-rl]">
        <span
          className="font-display line-clamp-1 min-h-0 flex-1 overflow-hidden text-center leading-tight font-medium tracking-wide text-ellipsis whitespace-nowrap"
          style={{ color: foil, fontSize: Math.max(9, Math.min(15, width * 0.34)), maxBlockSize: "100%" }}
        >
          {book.title}
        </span>
      </div>
      {book.authors[0] && width >= 24 && (
        <span
          className="small-caps absolute inset-x-0 bottom-[7%] flex justify-center overflow-hidden font-sans font-semibold whitespace-nowrap [writing-mode:vertical-rl]"
          style={{ color: foil, fontSize: 8, opacity: 0.85, maxBlockSize: "22%" }}
        >
          {book.authors[0]}
        </span>
      )}
      <SpineLighting />
    </div>
  )
}

/** Cylinder-ish lighting: dark hinge edges, soft highlight. */
function SpineLighting() {
  return (
    <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgb(0_0_0/0.35),rgb(255_255_255/0.16)_18%,transparent_45%,rgb(0_0_0/0.3))] shadow-[inset_0_1px_0_rgb(255_255_255/0.2)]" />
  )
}
