import { beforeAll, describe, expect, it } from "vitest"
import { cameraScene, decodeGreyPng, ean13Frame, ean13Modules, ean8Frame, encodePng, renderModules } from "../../../../fixtures/barcodes"
import { checkBarcode } from "@/lib/isbn"
import { createZxingDecoder } from "./zxing-decoder"

const CODES = ["9780441478125", "9783826662560", "9781526613639", "9780141439518"]

describe("real ZXing decoder on generated barcodes", () => {
  // The first call loads the whole @zxing/library bundle, which takes seconds when the full suite runs in parallel.
  // Pay for that here, with room, so each test below is only held to the time decoding takes.
  beforeAll(async () => {
    await createZxingDecoder()
  }, 60_000)

  it.each(CODES)("reads %s from a PNG round trip", async (code) => {
    const decoder = await createZxingDecoder()
    const frame = decodeGreyPng(encodePng(ean13Frame(code, { scale: 3 })))
    expect(decoder.decode(frame)).toBe(code)
  })

  it("reads a barcode from a noisy camera-like scene", async () => {
    const decoder = await createZxingDecoder()
    expect(decoder.decode(cameraScene("9780441478125"))).toBe("9780441478125")
  })

  it("reads a rotated barcode and a low-contrast one", async () => {
    const decoder = await createZxingDecoder()
    expect(decoder.decode(ean13Frame("9780141439518", { rotate90: true, scale: 3, width: 480, height: 640 }))).toBe("9780141439518")
    expect(decoder.decode(ean13Frame("9780141439518", { scale: 3, barLevel: 90, paperLevel: 190, noise: 8 }))).toBe("9780141439518")
  })

  it("reads an off-centre, small barcode in a large frame", async () => {
    const decoder = await createZxingDecoder()
    const frame = renderModules(ean13Modules("9783826662560"), { scale: 2, width: 960, height: 540, at: { x: 600, y: 300 }, barHeight: 50, paperLevel: 230, barLevel: 30 })
    expect(decoder.decode(frame)).toBe("9783826662560")
  })

  it("reads EAN-8 and answers null for a blank frame", async () => {
    const decoder = await createZxingDecoder()
    expect(decoder.decode(ean8Frame("96385074", { scale: 4 }))).toBe("96385074")
    expect(decoder.decode({ data: new Uint8ClampedArray(320 * 240 * 4).fill(200), width: 320, height: 240 })).toBeNull()
  })

  it("only yields codes that pass the ISBN checksum helper", async () => {
    const decoder = await createZxingDecoder()
    for (const code of CODES) expect(checkBarcode(decoder.decode(ean13Frame(code)) ?? "").valid).toBe(true)
  })
})
