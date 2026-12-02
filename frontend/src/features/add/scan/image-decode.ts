import type { BarcodeDecoder, Frame } from "./types"

async function frameOf(bitmap: ImageBitmap, maxSide: number): Promise<Frame | null> {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context) return null
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  return { data: image.data, width: image.width, height: image.height }
}

/**
 * Reads a barcode from a photo (the "take a picture of the barcode" fallback that works without live camera
 * access, e.g. on plain-HTTP LAN pages). Tries a few sizes because decoders prefer a barcode ~300-1200px wide.
 */
export async function decodeImageFile(file: Blob, decoder: BarcodeDecoder): Promise<string | null> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  try {
    for (const side of [1600, 1000, 640]) {
      const frame = await frameOf(bitmap, side)
      const raw = frame ? decoder.decode(frame) : null
      if (raw) return raw
    }
    return null
  } finally {
    bitmap.close()
  }
}
