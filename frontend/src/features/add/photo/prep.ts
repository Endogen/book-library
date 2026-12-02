/** Longest side handed to the OCR engine: big enough for cover type, small enough to stay quick on a phone. */
export const OCR_MAX_SIDE = 1800

export interface Pixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

/**
 * Greyscale plus a percentile contrast stretch, in place. Cover photos are rarely evenly lit: stretching the
 * 2nd..98th percentile of the luminance to the full range lifts faded type and flattens glare without
 * the ringing a hard threshold would add.
 */
export function enhanceForOcr(pixels: Pixels, clip = 0.02): Pixels {
  const { data } = pixels
  const histogram = new Uint32Array(256)
  const total = data.length / 4
  for (let i = 0; i < data.length; i += 4) {
    const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])
    data[i] = y
    histogram[y]++
  }
  let low = 0
  let high = 255
  for (let sum = 0; low < 255; low++) if ((sum += histogram[low]) > total * clip) break
  for (let sum = 0; high > 0; high--) if ((sum += histogram[high]) > total * clip) break
  const span = Math.max(1, high - low)
  for (let i = 0; i < data.length; i += 4) {
    const y = Math.max(0, Math.min(255, Math.round(((data[i] - low) * 255) / span)))
    data[i] = data[i + 1] = data[i + 2] = y
    data[i + 3] = 255
  }
  return pixels
}

/** Target size: the longest side at most `max`, never enlarged. */
export function ocrSize(width: number, height: number, max = OCR_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** Decode (honouring EXIF rotation), downscale, greyscale and stretch contrast: what the OCR engine reads. */
export async function prepareForOcr(source: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(source, { imageOrientation: "from-image" })
  try {
    const size = ocrSize(bitmap.width, bitmap.height)
    const canvas = document.createElement("canvas")
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext("2d", { willReadFrequently: true })
    if (!context) return source
    context.drawImage(bitmap, 0, 0, size.width, size.height)
    const image = context.getImageData(0, 0, size.width, size.height)
    enhanceForOcr(image)
    context.putImageData(image, 0, 0)
    return await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob ?? source), "image/png"))
  } finally {
    bitmap.close()
  }
}
