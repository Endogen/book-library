import type { CSSProperties } from "react"
import { clothFor, hashString, imageSrc, shade } from "@/lib/book-visuals"
import type { BookSummary } from "@/lib/api/schemas"

type SpineStyle = "classic" | "banded" | "modern" | "paperback"
const STYLES: SpineStyle[] = ["classic", "banded", "modern", "paperback", "classic", "banded"]

export function spineStyleFor(book: Pick<BookSummary, "id">): SpineStyle {
  return STYLES[hashString(book.id) % STYLES.length]
}

interface ShelfSpineProps {
  book: BookSummary
  width: number
  height: number
}

/** Cylinder lighting shared by every spine: hinge shadow, soft highlight, head and tail caps. */
const LIGHTING: CSSProperties = {
  backgroundImage:
    "linear-gradient(90deg, rgb(0 0 0 / 0.38), rgb(255 255 255 / 0.2) 16%, transparent 42%, rgb(0 0 0 / 0.34)), linear-gradient(180deg, rgb(255 255 255 / 0.16) 0 3px, transparent 3px calc(100% - 5px), rgb(0 0 0 / 0.3) calc(100% - 5px))",
}

/** Title font size (px): fits one vertical line of the available length, capped by the spine width. */
export function titleFontSize(title: string, width: number, height: number): number {
  const byWidth = width * 0.4
  const byLength = (height * 0.6) / (Math.max(title.length, 6) * 0.56)
  return Math.round(Math.max(8, Math.min(17, byWidth, byLength)) * 10) / 10
}

function Rule({ top, color, soft }: { top?: string; color: string; soft?: boolean }) {
  return <i className="absolute inset-x-[12%] block h-px" style={{ top, bottom: top ? undefined : "5%", background: color, opacity: soft ? 0.6 : 1 }} />
}

function VerticalText({ children, color, size, className = "", style }: { children: string; color: string; size: number; className?: string; style?: CSSProperties }) {
  return (
    <span
      className={`absolute block overflow-hidden text-center leading-none text-ellipsis whitespace-nowrap [writing-mode:vertical-rl] ${className}`}
      style={{ color, fontSize: size, ...style }}
    >
      {children}
    </span>
  )
}

interface Palette {
  base: string
  deep: string
  foil: string
  ink: string
}

function Classic({ book, width, height, p }: ShelfSpineProps & { p: Palette }) {
  const size = titleFontSize(book.title, width, height)
  return (
    <>
      <Rule top="5%" color={p.foil} />
      <Rule top="calc(5% + 3px)" color={p.foil} soft />
      <Rule color={p.foil} />
      <VerticalText color={p.foil} size={size} className="font-display font-medium tracking-wide" style={{ inset: "11% 0 24% 0", margin: "auto", width: size * 1.3 }}>
        {book.title}
      </VerticalText>
      {book.authors[0] && width >= 22 && (
        <VerticalText color={p.foil} size={8} className="small-caps font-sans font-semibold" style={{ left: 0, right: 0, bottom: "8%", maxHeight: "18%", opacity: 0.85 }}>
          {book.authors[0]}
        </VerticalText>
      )}
    </>
  )
}

function Banded({ book, width, height, p }: ShelfSpineProps & { p: Palette }) {
  const size = Math.min(titleFontSize(book.title, width, height), width * 0.34)
  const band = { background: `linear-gradient(180deg, ${shade(p.base, 0.22)}, ${p.deep} 60%, ${shade(p.base, 0.1)})`, boxShadow: `0 1px 0 ${p.foil}55, 0 -1px 0 rgb(0 0 0 / 0.4)` }
  return (
    <>
      {[7, 22, 78, 93].map((top) => (
        <i key={top} className="absolute inset-x-0 block h-[6px]" style={{ top: `${top}%`, ...band }} />
      ))}
      <i className="absolute inset-x-[14%] block" style={{ top: "27%", bottom: "27%", background: shade(p.deep, -0.15), border: `1px solid ${p.foil}`, boxShadow: `inset 0 0 0 2px ${shade(p.deep, -0.15)}, inset 0 0 0 3px ${p.foil}66` }} />
      <VerticalText color={p.foil} size={size} className="font-display font-semibold tracking-wide" style={{ inset: "30% 0 30% 0", margin: "auto", width: size * 1.3 }}>
        {book.title}
      </VerticalText>
      {book.authors[0] && width >= 24 && (
        <VerticalText color={p.foil} size={7.5} className="small-caps font-sans font-semibold" style={{ left: 0, right: 0, top: "81%", maxHeight: "11%", opacity: 0.85 }}>
          {book.authors[0]}
        </VerticalText>
      )}
    </>
  )
}

function Modern({ book, width, height, p }: ShelfSpineProps & { p: Palette }) {
  const size = Math.min(titleFontSize(book.title, width, height) * 0.92, width * 0.36)
  return (
    <>
      <i className="absolute inset-x-0 top-[3%] block h-[7%]" style={{ background: p.foil, opacity: 0.9 }} />
      <VerticalText color={p.ink} size={size} className="font-sans font-bold tracking-[0.08em] uppercase" style={{ inset: "16% 0 26% 0", margin: "auto", width: size * 1.2 }}>
        {book.title}
      </VerticalText>
      {book.authors[0] && width >= 22 && (
        <VerticalText color={p.ink} size={8} className="font-sans font-medium tracking-wider" style={{ left: 0, right: 0, bottom: "10%", maxHeight: "16%", opacity: 0.8 }}>
          {book.authors[0]}
        </VerticalText>
      )}
      <i className="absolute inset-x-[22%] bottom-[3.5%] block aspect-square" style={{ border: `1px solid ${p.ink}`, opacity: 0.7 }} />
    </>
  )
}

function Paperback({ book, width, height }: ShelfSpineProps) {
  const size = Math.min(titleFontSize(book.title, width, height) * 0.95, width * 0.36)
  return (
    <>
      <i className="absolute inset-x-0 top-0 block h-[27%]" style={{ background: "#f1e8d0", borderBottom: "2px solid #2a2118" }} />
      <i className="absolute inset-x-[20%] top-[3%] block h-px" style={{ background: "#2a2118", opacity: 0.6 }} />
      <VerticalText color="#2a2118" size={Math.min(size, 11)} className="font-display font-semibold" style={{ top: "6%", left: 0, right: 0, maxHeight: "19%" }}>
        {book.authors[0] ?? ""}
      </VerticalText>
      <VerticalText color="#f6efdd" size={size} className="font-display font-medium" style={{ inset: "31% 0 6% 0", margin: "auto", width: size * 1.3 }}>
        {book.title}
      </VerticalText>
    </>
  )
}

/**
 * A spine seen on the shelf. Uses the uploaded spine image when there is one; otherwise one of
 * four typographic bindings (foil classic, banded leather, modern sans, paperback) picked
 * by a stable hash, tinted with the book's spine colour.
 */
export function ShelfSpine({ book, width, height }: ShelfSpineProps) {
  if (book.spine_image_id) {
    return (
      <div className="relative size-full overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element -- backend image route */}
        <img src={imageSrc(book.spine_image_id, 240)} alt="" className="size-full object-cover" draggable={false} loading="lazy" decoding="async" />
        <div className="absolute inset-0" style={LIGHTING} />
      </div>
    )
  }
  const cloth = clothFor(book)
  const style = spineStyleFor(book)
  const paper = style === "paperback"
  const base = paper ? shade(cloth.base, 0.12) : cloth.base
  const palette: Palette = { base, deep: shade(base, -0.38), foil: cloth.light ? "#3b2f14" : "#e1c37a", ink: cloth.light ? "#1b1612" : "#f3ead2" }
  const props = { book, width, height, p: palette }
  return (
    <div className="relative size-full overflow-hidden" style={{ background: `linear-gradient(90deg, ${shade(base, 0.1)}, ${base} 35%, ${palette.deep})` }}>
      <div className="cloth absolute inset-0" />
      {style === "classic" && <Classic {...props} />}
      {style === "banded" && <Banded {...props} />}
      {style === "modern" && <Modern {...props} />}
      {style === "paperback" && <Paperback {...props} />}
      <div className="pointer-events-none absolute inset-0" style={LIGHTING} />
    </div>
  )
}
