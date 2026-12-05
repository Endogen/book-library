import { Check, ExternalLink } from "lucide-react"
import type { MouseEvent, ReactNode } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { RarityBadge } from "@/components/codex/RarityBadge"
import { RatingStars } from "@/components/codex/RatingStars"
import { useLengthUnit } from "@/hooks/use-length-unit"
import { formatDimensions } from "@/lib/dimensions"
import { humanize } from "@/lib/filters/codec"
import { readingPercent } from "@/lib/reading-progress"
import { cn } from "@/lib/utils"
import { chipWidth, fitChips, moreWidth } from "./chip-fit"
import { COLUMN_SPECS, formatDate, formatDelta, plainValue, price, valueDelta, type ListRow } from "./columns"
import type { ListDensity } from "./column-config"

export interface CellEnv {
  locale: string
  density: ListDensity
  /** Detail-only columns show a placeholder until the full book arrives. */
  loading: boolean
  /** Opens (or selects) the row's book; the title is the row's primary button. */
  activate: (event: MouseEvent) => void
  /** Content width of the table cell in px. Absent on the phone cards, where nothing is cut and chips wrap. */
  width?: number
}

/** Cover thumbnail width per density; row heights in `layout.ts` leave room for the 2:3 height. */
export const COVER_WIDTH: Record<ListDensity, number> = { compact: 24, comfortable: 36, spacious: 52 }
const COVER_CLASS: Record<ListDensity, string> = { compact: "w-6", comfortable: "w-9", spacious: "w-[52px]" }

const DASH = <span className="text-muted-foreground/60">—</span>

const orDash = (value: ReactNode): ReactNode => (value === null || value === undefined || value === "" ? DASH : value)

/**
 * Tags or categories. In the table, as many chips as the column's width holds, then "+N" for the rest (`chip-fit.ts`);
 * the last chip shown truncates rather than being cut off if the measurement is a pixel short. On the cards, all of them.
 */
function Chips({ items, tone, width }: { items: readonly string[]; tone: "tag" | "category"; width: number | undefined }) {
  if (items.length === 0) return DASH
  const shown = width === undefined ? items : items.slice(0, fitChips(items.map(chipWidth), width, moreWidth))
  return (
    <span className={cn("flex min-w-0 items-center gap-1", width === undefined ? "flex-wrap" : "overflow-hidden")} title={items.join(", ")}>
      {shown.map((item, i) => (
        <span
          key={item}
          className={cn(
            "max-w-[9rem] truncate border px-1.5 py-px text-[0.6875rem] leading-4",
            i === shown.length - 1 ? "min-w-0" : "shrink-0",
            tone === "tag" ? "border-rule-strong bg-muted text-foreground" : "border-transparent bg-accent text-accent-foreground",
          )}
        >
          {item}
        </span>
      ))}
      {items.length > shown.length && <span className="numeric shrink-0 text-[0.6875rem] text-muted-foreground">+{items.length - shown.length}</span>}
    </span>
  )
}

/** The size in the unit chosen for this browser (see `useLengthUnit`). */
function SizeCell({ dimensions }: { dimensions: ListRow["dimensions"] }) {
  const [unit] = useLengthUnit()
  const size = formatDimensions(dimensions, unit)
  return size === "—" ? DASH : <span className="numeric">{size}</span>
}

function Flag({ on }: { on: boolean }) {
  return on ? (
    <span className="inline-flex items-center gap-1 text-success">
      <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
      Yes
    </span>
  ) : (
    DASH
  )
}

function Money({ value, currency, env }: { value: number | null; currency: string | null; env: CellEnv }) {
  return value === null ? DASH : <span className="numeric">{price(value, currency, env.locale)}</span>
}

function Delta({ row }: { row: ListRow }) {
  const delta = valueDelta(row)
  if (delta === null) return DASH
  const tone = delta > 0 ? "text-success" : delta < 0 ? "text-destructive" : "text-muted-foreground"
  return <span className={cn("numeric font-medium", tone)}>{formatDelta(delta)}</span>
}

function Title({ row, env }: { row: ListRow; env: CellEnv }) {
  return (
    <span className="block min-w-0">
      <button
        type="button"
        tabIndex={-1}
        onClick={(e) => {
          e.stopPropagation()
          env.activate(e)
        }}
        className="block max-w-full truncate text-left font-display text-[0.9375rem] font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {row.title}
      </button>
      {env.density !== "compact" && row.subtitle && <span className="block truncate text-xs text-muted-foreground">{row.subtitle}</span>}
    </span>
  )
}

function Cover({ row, env }: { row: ListRow; env: CellEnv }) {
  return <BookCover book={row} alt="" elevation="none" className={cn("shrink-0", COVER_CLASS[env.density])} sizes={`${COVER_WIDTH[env.density]}px`} />
}

function Swatch({ color }: { color: string | null }) {
  if (!color) return DASH
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className="size-4 border border-rule-strong" style={{ backgroundColor: color }} />
      <span className="numeric text-xs">{color}</span>
    </span>
  )
}

function Link({ href }: { href: string | null | undefined }) {
  if (!href) return DASH
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-brass-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
      Open <ExternalLink className="size-3" aria-hidden="true" />
    </a>
  )
}

type Renderer = (row: ListRow, env: CellEnv) => ReactNode

const text = (value: (row: ListRow) => string | number | null | undefined): Renderer =>
  function TextCell(row) {
    return orDash(value(row))
  }

const clamp = (value: (row: ListRow) => string | null | undefined): Renderer =>
  function ClampCell(row) {
    const v = value(row)
    return v ? <span className="line-clamp-2 text-xs leading-snug text-muted-foreground">{v}</span> : DASH
  }

const date = (value: (row: ListRow) => string | null | undefined): Renderer =>
  function DateCell(row) {
    return <span className="numeric">{formatDate(value(row))}</span>
  }

const enumText = (value: (row: ListRow) => string | null | undefined): Renderer =>
  function EnumCell(row) {
    const v = value(row)
    return v ? humanize(v) : DASH
  }

/** The status; for a book being read, a brass rule under the word says how far in the bookmark is. */
function ReadStatus({ row }: { row: ListRow }) {
  if (!row.read_status) return DASH
  const percent = row.read_status === "reading" ? readingPercent(row.current_page, row.page_count) : null
  if (percent === null) return <span className="truncate">{humanize(row.read_status)}</span>
  return (
    <span className="inline-flex min-w-0 flex-col gap-1" title={`${percent}% read`}>
      <span className="truncate">
        {humanize(row.read_status)}
        <span className="sr-only">, {percent}% read</span>
      </span>
      <span aria-hidden="true" className="block h-0.5 w-full bg-sunken shadow-[inset_0_0_0_1px_var(--border)]">
        <span className="block h-full bg-brass" style={{ width: `${percent}%` }} />
      </span>
    </span>
  )
}

const RENDERERS: Record<string, Renderer> = {
  cover: (r, e) => <Cover row={r} env={e} />,
  title: (r, e) => <Title row={r} env={e} />,
  subtitle: text((r) => r.subtitle),
  authors: text((r) => r.authors.join(", ")),
  barcode: (r) => orDash(r.barcode && <span className="numeric">{r.barcode}</span>),
  isbn10: (r) => orDash(r.isbn10 && <span className="numeric">{r.isbn10}</span>),
  series_name: text((r) => r.series_name),
  series_index: (r) => orDash(r.series_index !== null && <span className="numeric">{r.series_index}</span>),
  published_date: date((r) => r.published_date),
  page_count: (r) => orDash(r.page_count !== null && <span className="numeric">{r.page_count}</span>),
  binding: enumText((r) => r.binding),
  publisher: text((r) => r.publisher),
  language: (r) => orDash(r.language && <span className="uppercase">{r.language}</span>),
  edition: text((r) => r.edition),
  dimensions: (r) => <SizeCell dimensions={r.dimensions} />,
  summary: clamp((r) => r.summary),
  categories: (r, e) => <Chips items={r.categories} tone="category" width={e.width} />,
  tags: (r, e) => <Chips items={r.tags} tone="tag" width={e.width} />,
  rarity: (r) => (r.rarity ? <RarityBadge rarity={r.rarity} /> : DASH),
  has_file: (r) => <Flag on={r.has_file} />,
  rating: (r) => (r.rating === null ? DASH : <RatingStars value={r.rating} size={13} />),
  read_status: (r) => <ReadStatus row={r} />,
  started_date: date((r) => r.started_date),
  read_date: date((r) => r.read_date),
  condition: enumText((r) => r.condition),
  is_signed: (r) => <Flag on={r.is_signed} />,
  is_first_edition: (r) => <Flag on={r.is_first_edition} />,
  buy_price: (r, e) => <Money value={r.buy_price} currency={r.buy_currency} env={e} />,
  buy_date: date((r) => r.buy_date),
  bought_at: text((r) => r.bought_at),
  location: text((r) => r.location),
  lent_to: text((r) => r.lent_to),
  notes: clamp((r) => r.notes),
  live_price: (r, e) => <Money value={r.live_price} currency={r.live_currency} env={e} />,
  value_delta: (r) => <Delta row={r} />,
  live_availability: enumText((r) => r.live_availability),
  live_source: text((r) => r.live_source),
  live_url: (r) => <Link href={r.live_url} />,
  live_checked_at: date((r) => r.live_checked_at),
  created_at: date((r) => r.created_at),
  updated_at: date((r) => r.updated_at),
  metadata_source: text((r) => r.metadata_source),
  spine_color: (r) => <Swatch color={r.spine_color} />,
}

const PLACEHOLDER = <span className="text-muted-foreground/50">…</span>

/** The content of one cell. Detail-only columns show a placeholder until the full book has loaded. */
export function renderCell(key: string, row: ListRow, env: CellEnv): ReactNode {
  if (env.loading && COLUMN_SPECS[key]?.detail) return PLACEHOLDER
  const render = RENDERERS[key]
  return render ? render(row, env) : orDash(plainValue(key, row, env.locale))
}
