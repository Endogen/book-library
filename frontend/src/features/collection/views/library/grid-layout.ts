/** Pure sizing for the poster grid and rails; the views only render what this computes. */
export const DENSITIES = ["s", "m", "l"] as const
export type Density = (typeof DENSITIES)[number]

export const DENSITY_LABELS: Record<Density, string> = { s: "Small", m: "Medium", l: "Large" }

/** Target card width (px) per density; the grid rounds to the nearest whole number of columns. */
export const DENSITY_WIDTH: Record<Density, number> = { s: 104, m: 150, l: 210 }

export const GRID_GAP = 16
/** Title + author caption under a poster. */
export const CAPTION = 54
/** Vertical breathing room between grid rows (the card lifts into it on hover). */
export const ROW_GAP = 22
const ASPECT = 1.5

export interface GridMetrics {
  cols: number
  cardWidth: number
  coverHeight: number
  /** Full row height including caption and gap: the virtualiser size for one row. */
  rowHeight: number
}

export function gridMetrics(width: number, density: Density): GridMetrics {
  const target = DENSITY_WIDTH[density]
  const cols = Math.max(1, Math.round((width + GRID_GAP) / (target + GRID_GAP)))
  const cardWidth = Math.floor((width - GRID_GAP * (cols - 1)) / cols)
  const coverHeight = Math.round(cardWidth * ASPECT)
  return { cols, cardWidth, coverHeight, rowHeight: coverHeight + CAPTION + ROW_GAP }
}

/** Splits books into grid rows of `cols`. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const rows: T[][] = []
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size))
  return rows
}

/** Card size inside a rail: fixed per density, not stretched to the container. */
export function railMetrics(density: Density) {
  const cardWidth = DENSITY_WIDTH[density] + (density === "s" ? 8 : 10)
  const coverHeight = Math.round(cardWidth * ASPECT)
  return { cardWidth, coverHeight, height: coverHeight + CAPTION + 14 }
}

/** Page count -> thickness (px) of the 3D edge shown while a poster tilts. */
export function edgeThickness(pageCount: number | null): number {
  const pages = pageCount ?? 260
  return Math.round(Math.max(6, Math.min(18, pages / 45)))
}

/** Maps a pointer position inside a card to tilt angles (degrees) and glare position (percent). */
export function tiltFor(x: number, y: number, width: number, height: number, max = 14) {
  const nx = Math.max(0, Math.min(1, x / width))
  const ny = Math.max(0, Math.min(1, y / height))
  return { ry: (nx - 0.5) * 2 * max, rx: -(ny - 0.5) * 2 * max, mx: Math.round(nx * 100), my: Math.round(ny * 100) }
}
