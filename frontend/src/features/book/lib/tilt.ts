/** Pointer position -> rotation of a tilting cover. Pure so it can be tested without a DOM. */

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

export interface Tilt {
  /** Degrees around the X axis (positive tips the top towards the viewer's back). */
  rx: number
  /** Degrees around the Y axis. */
  ry: number
  /** Pointer position inside the box, 0..1 on each axis (for the light glare). */
  px: number
  py: number
}

export const REST: Tilt = { rx: 0, ry: 0, px: 0.5, py: 0.5 }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

export function tiltFromPoint(rect: Rect, x: number, y: number, max = 12): Tilt {
  if (!(rect.width > 0) || !(rect.height > 0)) return REST
  const px = clamp01((x - rect.left) / rect.width)
  const py = clamp01((y - rect.top) / rect.height)
  // Left edge up to the right: the cover turns towards the pointer.
  return { rx: (0.5 - py) * 2 * max, ry: (px - 0.5) * 2 * max, px, py }
}

/** A gentle drift used instead of pointer tracking on touch devices and while idle. */
export function driftTilt(t: number, max = 5): Tilt {
  const rx = Math.sin(t / 1900) * max * 0.6
  const ry = Math.cos(t / 2300) * max
  return { rx, ry, px: 0.5 + ry / (max * 4), py: 0.5 - rx / (max * 4) }
}

/** Thickness of the book block as a share of the cover width (a paperback is about 0.1, a doorstop 0.3). */
export function thicknessRatio(book: { page_count: number | null; dimensions: { width_mm: number | null; thickness_mm: number | null } | null }): number {
  const width = book.dimensions?.width_mm ?? 135
  const measured = book.dimensions?.thickness_mm
  const mm = measured && measured > 0 ? measured : book.page_count ? book.page_count * 0.055 : 14
  return Math.min(0.3, Math.max(0.04, mm / width))
}
