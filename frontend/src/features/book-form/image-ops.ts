import { flattenedSize, toPixels, warp, type Quad } from "./perspective"

export interface Size {
  width: number
  height: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type Rotation = 0 | 90 | 180 | 270

export const nextRotation = (r: Rotation, dir: 1 | -1): Rotation => ((r + dir * 90 + 360) % 360) as Rotation

/** Size after rotating by `rotation`. */
export function rotatedSize(size: Size, rotation: Rotation): Size {
  return rotation === 90 || rotation === 270 ? { width: size.height, height: size.width } : size
}

/**
 * Largest rectangle of aspect `ratio` (width / height) inside `size`, positioned by `pan` (-1..1 on each axis,
 * 0 = centred). `ratio` null keeps the whole image.
 */
export function cropRect(size: Size, ratio: number | null, pan: { x: number; y: number } = { x: 0, y: 0 }): Rect {
  if (ratio === null || ratio <= 0) return { x: 0, y: 0, width: size.width, height: size.height }
  const fitsWidth = size.width / size.height > ratio
  const width = fitsWidth ? size.height * ratio : size.width
  const height = fitsWidth ? size.height : size.width / ratio
  const clamp = (v: number) => Math.max(-1, Math.min(1, v))
  return {
    x: ((size.width - width) / 2) * (1 + clamp(pan.x)),
    y: ((size.height - height) / 2) * (1 + clamp(pan.y)),
    width,
    height,
  }
}

/** Scales `size` down so the longest side is at most `max` (never up). */
export function fitWithin(size: Size, max: number): Size {
  const scale = Math.min(1, max / Math.max(size.width, size.height))
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) }
}

export const COVER_RATIOS = [
  { id: "original", label: "Original", ratio: null },
  { id: "book", label: "Book 2:3", ratio: 2 / 3 },
  { id: "tall", label: "3:4", ratio: 3 / 4 },
  { id: "square", label: "Square", ratio: 1 },
] as const

export type RatioId = (typeof COVER_RATIOS)[number]["id"]

export interface Edit {
  rotation: Rotation
  ratio: RatioId
  pan: { x: number; y: number }
  /** The cover's four corners in the photo, as fractions of it (0..1): flattened first, then rotated and cropped. */
  corners: Quad | null
}

export const NO_EDIT: Edit = { rotation: 0, ratio: "original", pan: { x: 0, y: 0 }, corners: null }

export const isUnedited = (e: Edit) => e.rotation === 0 && e.ratio === "original" && e.corners === null

const ratioOf = (id: RatioId) => COVER_RATIOS.find((r) => r.id === id)?.ratio ?? null

/** Source rectangle (in the flattened, ROTATED image) and output size for an edit; pure so it can be unit tested. */
export function plan(source: Size, edit: Edit, maxSide = 1600): { rotated: Size; crop: Rect; output: Size } {
  const base = edit.corners ? flattenedSize(toPixels(edit.corners, source)) : source
  const rotated = rotatedSize(base, edit.rotation)
  const crop = cropRect(rotated, ratioOf(edit.ratio), edit.pan)
  return { rotated, crop, output: fitWithin({ width: crop.width, height: crop.height }, maxSide) }
}

function canvas2d(size: Size): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas")
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas is not available")
  return [canvas, ctx]
}

/**
 * The cornered part of the photo, flattened. The photo is first scaled to at most twice the output size (a phone
 * photo has 12 MP; the warp never needs more than it keeps), so the bilinear lookup never shrinks much.
 */
function flatten(bitmap: ImageBitmap, corners: Quad, maxSide: number): HTMLCanvasElement {
  const work = fitWithin({ width: bitmap.width, height: bitmap.height }, maxSide * 2)
  const [, sctx] = canvas2d(work)
  sctx.drawImage(bitmap, 0, 0, work.width, work.height)
  const quad = toPixels(corners, work)
  const size = fitWithin(flattenedSize(quad), maxSide)
  const flat = warp(sctx.getImageData(0, 0, work.width, work.height), quad, size)
  const [out, octx] = canvas2d(size)
  octx.putImageData(new ImageData(flat.data, size.width, size.height), 0, 0)
  return out
}

/** Applies straightening + rotation + crop on a canvas and returns a JPEG (or PNG for transparent sources) blob. Browser only. */
export async function applyEdit(blob: Blob, edit: Edit, maxSide = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" })
  try {
    const source = edit.corners ? flatten(bitmap, edit.corners, maxSide) : bitmap
    const { rotated, crop, output } = plan({ width: source.width, height: source.height }, { ...edit, corners: null }, maxSide)
    // Draw the rotated full image to an intermediate canvas, then cut the crop out of it.
    const full = document.createElement("canvas")
    full.width = rotated.width
    full.height = rotated.height
    const fctx = full.getContext("2d")
    if (!fctx) throw new Error("Canvas is not available")
    fctx.translate(rotated.width / 2, rotated.height / 2)
    fctx.rotate((edit.rotation * Math.PI) / 180)
    fctx.drawImage(source, -source.width / 2, -source.height / 2)
    const out = document.createElement("canvas")
    out.width = output.width
    out.height = output.height
    const octx = out.getContext("2d")
    if (!octx) throw new Error("Canvas is not available")
    octx.drawImage(full, crop.x, crop.y, crop.width, crop.height, 0, 0, output.width, output.height)
    const mime = blob.type === "image/png" ? "image/png" : "image/jpeg"
    return await new Promise<Blob>((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the image"))), mime, 0.9))
  } finally {
    bitmap.close()
  }
}
