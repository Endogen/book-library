/** Pure helpers behind BookCover / Spine: image URLs, bookcloth colours, spine geometry. */
import type { BookSummary } from "@/lib/api/schemas"

/* ------------------------------------------------------------------ images */

const IMAGE_ROUTE = "/api/v1/images"

export function imageSrc(id: string, width?: number): string {
  return `${IMAGE_ROUTE}/${encodeURIComponent(id)}${width ? `?w=${width}` : ""}`
}

export function imageSrcSet(id: string, widths: readonly number[]): string {
  return widths.map((w) => `${imageSrc(id, w)} ${w}w`).join(", ")
}

/* ------------------------------------------------------------------ colour */

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

function parseHex(hex: string): [number, number, number] | null {
  const m = HEX.exec(hex.trim())
  if (!m) return null
  const raw = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1]
  return [0, 2, 4].map((i) => parseInt(raw.slice(i, i + 2), 16)) as [number, number, number]
}

const toHex = ([r, g, b]: number[]) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`

/** Mix towards white (amount > 0) or black (amount < 0). */
export function shade(hex: string, amount: number): string {
  const rgb = parseHex(hex)
  if (!rgb) return hex
  const target = amount >= 0 ? 255 : 0
  const t = Math.min(1, Math.abs(amount))
  return toHex(rgb.map((v) => v + (target - v) * t))
}

function relativeLuminance(hex: string): number {
  const rgb = parseHex(hex) ?? [0, 0, 0]
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Which text tone is readable on this background. */
export function contrastText(background: string): "light" | "dark" {
  return relativeLuminance(background) > 0.32 ? "dark" : "light"
}

/** Curated bookcloth dyes used when a book has no spine colour. */
const CLOTHS = ["#6e1f2a", "#1f3a2e", "#1c2a44", "#4a2b3f", "#7a4a1d", "#2f3e46", "#3d2b1f", "#2d4a4a", "#5c2a1f", "#35374f"] as const

export function hashString(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export interface Cloth {
  base: string
  deep: string
  light: boolean
}

export function clothFor(book: Pick<BookSummary, "title" | "spine_color">): Cloth {
  const given = book.spine_color && parseHex(book.spine_color) ? book.spine_color : null
  const raw = given ?? CLOTHS[hashString(book.title) % CLOTHS.length]
  const base = toHex(parseHex(raw) ?? [0, 0, 0])
  return { base, deep: shade(base, -0.38), light: contrastText(base) === "dark" }
}

/* -------------------------------------------------------------------- text */

export function initialsOf(title: string): string {
  return title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("")
}

/** Title font-size in container-width percent (cqw): long titles shrink. */
export function titleScale(title: string): number {
  const len = title.length
  if (len <= 12) return 15
  if (len <= 24) return 12
  if (len <= 40) return 9.5
  return 8
}

/* ------------------------------------------------------------------- spine */

const DEFAULT_HEIGHT_MM = 210
const DEFAULT_THICKNESS_MM = 24
const MM_PER_PAGE = 0.07

export function spineMetrics(
  book: Pick<BookSummary, "dimensions" | "page_count">,
  pxPerMm: number,
): { width: number; height: number } {
  const dims = book.dimensions
  const fromPages = book.page_count ? Math.max(10, book.page_count * MM_PER_PAGE) : DEFAULT_THICKNESS_MM
  const thickness = dims?.thickness_mm ?? fromPages
  const height = dims?.height_mm ?? DEFAULT_HEIGHT_MM
  return { width: Math.round(thickness * pxPerMm), height: Math.round(height * pxPerMm) }
}
