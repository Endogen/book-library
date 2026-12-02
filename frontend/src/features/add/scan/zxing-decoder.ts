import type { DecodeHintType } from "@zxing/library"
import type { BarcodeDecoder, Frame } from "./types"

/** Greyscale (luma) of an RGBA frame; ZXing wants one byte per pixel. */
export function toLuminance(frame: Frame): Uint8ClampedArray {
  const { data, width, height } = frame
  const out = new Uint8ClampedArray(width * height)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8
  }
  return out
}

/** Rotates a single-channel image 90 degrees clockwise (ZXing-js cannot rotate an RGBLuminanceSource itself). */
export function rotateLuminance(luma: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(luma.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) out[x * height + (height - 1 - y)] = luma[y * width + x]
  }
  return out
}

/**
 * ZXing multi-format reader restricted to the retail product codes (EAN-13/ISBN-13, EAN-8, UPC-A/E).
 * `@zxing/library` is imported lazily so it stays out of the main bundle until a scanner opens.
 */
export async function createZxingDecoder(): Promise<BarcodeDecoder> {
  const { BarcodeFormat, BinaryBitmap, DecodeHintType: Hint, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } = await import("@zxing/library")
  const hints = new Map<DecodeHintType, unknown>([
    [Hint.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]],
    [Hint.TRY_HARDER, true],
  ])
  const reader = new MultiFormatReader()
  reader.setHints(hints)
  const read = (luma: Uint8ClampedArray, width: number, height: number): string | null => {
    try {
      return reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luma, width, height)))).getText()
    } catch {
      // NotFound / Checksum / Format exceptions simply mean "no barcode in this frame".
      return null
    }
  }
  return {
    decode(frame) {
      const luma = toLuminance(frame)
      return read(luma, frame.width, frame.height) ?? read(rotateLuminance(luma, frame.width, frame.height), frame.height, frame.width)
    },
  }
}
