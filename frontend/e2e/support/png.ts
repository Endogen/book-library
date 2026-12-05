import { inflateSync } from "node:zlib"

/** Decoded image: RGBA, 8 bits per channel, row-major. */
export interface Pixels {
  width: number
  height: number
  data: Uint8Array
}

const paeth = (a: number, b: number, c: number) => {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/** Undoes one row's PNG filter in place (`prev` is the previous, already unfiltered row). */
function unfilter(type: number, row: Uint8Array, prev: Uint8Array, bpp: number) {
  for (let i = 0; i < row.length; i++) {
    const left = i >= bpp ? row[i - bpp] : 0
    const up = prev[i]
    const upLeft = i >= bpp ? prev[i - bpp] : 0
    const add = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][type]
    row[i] = (row[i] + add) & 0xff
  }
}

/** The image header and the compressed pixel data of a PNG file. */
function readChunks(buf: Buffer) {
  let pos = 8
  const head = { width: 0, height: 0, channels: 0, idat: [] as Buffer[] }
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString("ascii", pos + 4, pos + 8)
    const body = buf.subarray(pos + 8, pos + 8 + len)
    if (type === "IHDR") Object.assign(head, header(body))
    else if (type === "IDAT") head.idat.push(body)
    pos += 12 + len
  }
  return head
}

function header(body: Buffer) {
  const [depth, colour, interlace] = [body[8], body[9], body[12]]
  if (depth !== 8 || interlace !== 0 || (colour !== 2 && colour !== 6)) throw new Error(`unsupported PNG (depth ${depth}, colour type ${colour}, interlace ${interlace})`)
  return { width: body.readUInt32BE(0), height: body.readUInt32BE(4), channels: colour === 6 ? 4 : 3 }
}

/**
 * Minimal PNG decoder for the screenshots Playwright takes: 8-bit RGB or RGBA, not interlaced (that is all it writes).
 * Enough to look at pixels in a spec without a dependency.
 */
export function decodePng(buf: Buffer): Pixels {
  const { width, height, channels, idat } = readChunks(buf)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const data = new Uint8Array(width * height * 4)
  let prev = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const row = Uint8Array.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
    unfilter(raw[y * (stride + 1)], row, prev, channels)
    for (let x = 0; x < width; x++) {
      data.set(row.subarray(x * channels, x * channels + 3), (y * width + x) * 4)
      data[(y * width + x) * 4 + 3] = channels === 4 ? row[x * channels + 3] : 255
    }
    prev = row
  }
  return { width, height, data }
}
