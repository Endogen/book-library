/**
 * Test-only barcode renderer: EAN-13 / EAN-8 modules -> RGBA frames -> PNG / Y4M bytes.
 * Used by unit tests, Playwright setup (fake camera video) and developers, so "camera input" never
 * needs binary assets in git. Node only (zlib); the browser never imports it.
 */
import { deflateSync, inflateSync } from "node:zlib"

export interface RawFrame {
  data: Uint8ClampedArray
  width: number
  height: number
}

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"]
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"]
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"]
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"]

/** Bar/space modules (true = bar) of an EAN-13 including guards: 95 modules. */
export function ean13Modules(code: string): boolean[] {
  if (!/^\d{13}$/.test(code)) throw new Error("EAN-13 needs 13 digits")
  const digits = [...code].map(Number)
  const parity = PARITY[digits[0]]
  let bits = "101"
  for (let i = 0; i < 6; i++) bits += (parity[i] === "L" ? L : G)[digits[i + 1]]
  bits += "01010"
  for (let i = 7; i < 13; i++) bits += R[digits[i]]
  bits += "101"
  return [...bits].map((b) => b === "1")
}

export function ean8Modules(code: string): boolean[] {
  if (!/^\d{8}$/.test(code)) throw new Error("EAN-8 needs 8 digits")
  const d = [...code].map(Number)
  let bits = "101"
  for (let i = 0; i < 4; i++) bits += L[d[i]]
  bits += "01010"
  for (let i = 4; i < 8; i++) bits += R[d[i]]
  bits += "101"
  return [...bits].map((b) => b === "1")
}

export interface RenderOptions {
  /** Pixels per module. */
  scale?: number
  /** Bar height in px. */
  barHeight?: number
  /** Quiet zone in modules (only used for the tight image). */
  quiet?: number
  /** Output canvas size; the barcode is centred (or placed at `at`). Defaults to the tight image. */
  width?: number
  height?: number
  at?: { x: number; y: number }
  /** Grey level of the bars (0 = black) and of the paper (255 = white). */
  barLevel?: number
  paperLevel?: number
  /** Rotate by 90 degrees clockwise. */
  rotate90?: boolean
  /** Deterministic noise amplitude (0-255). */
  noise?: number
}

export function rotate90(frame: RawFrame): RawFrame {
  const { width, height } = frame
  const out = new Uint8ClampedArray(frame.data.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4
      const dst = (x * height + (height - 1 - y)) * 4
      out.set(frame.data.subarray(src, src + 4), dst)
    }
  }
  return { data: out, width: height, height: width }
}

interface Layout {
  scale: number
  width: number
  height: number
  x0: number
  y0: number
  barHeight: number
  codeW: number
}

function layoutOf(count: number, opts: RenderOptions): Layout {
  const scale = opts.scale ?? 3
  const quiet = opts.quiet ?? 10
  const barHeight = opts.barHeight ?? 80 * (scale / 3)
  const codeW = count * scale
  const width = opts.width ?? codeW + quiet * 2 * scale
  const height = opts.height ?? barHeight + 20 * (scale / 3)
  return { scale, width, height, barHeight, codeW, x0: opts.at?.x ?? Math.round((width - codeW) / 2), y0: opts.at?.y ?? Math.round((height - barHeight) / 2) }
}

/** Deterministic noise in [-1, 1] so generated fixtures never change between runs. */
function noiseSource(): () => number {
  let seed = 1234567
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 0xffffffff - 0.5) * 2
}

/** Renders modules to an opaque greyscale RGBA frame. */
export function renderModules(modules: boolean[], opts: RenderOptions = {}): RawFrame {
  const l = layoutOf(modules.length, opts)
  const bar = opts.barLevel ?? 0
  const paper = opts.paperLevel ?? 255
  const noise = opts.noise ?? 0
  const rnd = noiseSource()
  const data = new Uint8ClampedArray(l.width * l.height * 4)
  const isBar = (x: number, y: number) => y >= l.y0 && y < l.y0 + l.barHeight && x >= l.x0 && x < l.x0 + l.codeW && modules[Math.floor((x - l.x0) / l.scale)]
  for (let y = 0; y < l.height; y++) {
    for (let x = 0; x < l.width; x++) {
      const v = Math.max(0, Math.min(255, (isBar(x, y) ? bar : paper) + (noise ? rnd() * noise : 0)))
      const i = (y * l.width + x) * 4
      data[i] = data[i + 1] = data[i + 2] = v
      data[i + 3] = 255
    }
  }
  const frame = { data, width: l.width, height: l.height }
  return opts.rotate90 ? rotate90(frame) : frame
}

export const ean13Frame = (code: string, opts?: RenderOptions) => renderModules(ean13Modules(code), opts)
export const ean8Frame = (code: string, opts?: RenderOptions) => renderModules(ean8Modules(code), opts)

/** A camera-like scene: the barcode on a bigger, slightly noisy, off-white "table". */
export function cameraScene(code: string, size = { width: 640, height: 480 }): RawFrame {
  return ean13Frame(code, { scale: 3, width: size.width, height: size.height, paperLevel: 225, barLevel: 35, noise: 10 })
}

/* ------------------------------------------------------------------ PNG */

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, payload: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(payload.length)
  const body = Buffer.concat([Buffer.from(type, "ascii"), payload])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

/** Encodes an opaque RGBA frame as an 8-bit greyscale PNG (filter 0). */
export function encodePng(frame: RawFrame): Buffer {
  const { width, height, data } = frame
  const raw = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) raw[y * (width + 1) + 1 + x] = data[(y * width + x) * 4]
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 0 // greyscale
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))])
}

/** Decodes the PNGs `encodePng` writes (8-bit greyscale, filter 0) back to RGBA. */
export function decodeGreyPng(png: Buffer): RawFrame {
  let offset = 8
  let width = 0
  let height = 0
  const idat: Buffer[] = []
  while (offset < png.length) {
    const len = png.readUInt32BE(offset)
    const type = png.toString("ascii", offset + 4, offset + 8)
    const payload = png.subarray(offset + 8, offset + 8 + len)
    if (type === "IHDR") {
      width = payload.readUInt32BE(0)
      height = payload.readUInt32BE(4)
    } else if (type === "IDAT") idat.push(payload)
    offset += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = raw[y * (width + 1) + 1 + x]
      const i = (y * width + x) * 4
      data[i] = data[i + 1] = data[i + 2] = v
      data[i + 3] = 255
    }
  }
  return { data, width, height }
}

/* ------------------------------------------------------------------ Y4M */

/**
 * YUV4MPEG2 (4:2:0) video for Chromium's `--use-file-for-fake-video-capture`.
 * All frames share one (even) size; `holdFrames` repeats each so the scanner has time to lock on.
 */
export function y4mFromFrames(frames: RawFrame[], opts: { fps?: number; holdFrames?: number } = {}): Buffer {
  const fps = opts.fps ?? 10
  const hold = opts.holdFrames ?? 20
  const { width, height } = frames[0]
  const parts: Buffer[] = [Buffer.from(`YUV4MPEG2 W${width} H${height} F${fps}:1 Ip A1:1 C420jpeg\n`, "ascii")]
  for (const frame of frames) {
    const luma = Buffer.alloc(width * height)
    for (let i = 0; i < width * height; i++) luma[i] = frame.data[i * 4]
    const chroma = Buffer.alloc((width / 2) * (height / 2), 128)
    const body = Buffer.concat([Buffer.from("FRAME\n", "ascii"), luma, chroma, chroma])
    for (let n = 0; n < hold; n++) parts.push(body)
  }
  return Buffer.concat(parts)
}
