/**
 * What the (synchronous, browser-hosted) mock needs to write a real `.codex` file: CRC-32, SHA-256 and a ZIP writer.
 * Entries are stored, not deflated: the archive stays small (the fixture data is a few KB) and every unzip tool,
 * the frontend's own `zip-reader.ts` and the real backend's importer read it.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

// prettier-ignore
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))

/** Hex SHA-256 (the manifest's per-entry hash). `crypto.subtle` is async, the mock is not. */
export function sha256Hex(bytes: Uint8Array): string {
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  const bits = bytes.length * 8
  view.setUint32(padded.length - 8, Math.floor(bits / 2 ** 32))
  view.setUint32(padded.length - 4, bits >>> 0)
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19])
  const w = new Uint32Array(64)
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, k] = h
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
      k = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    ;[a, b, c, d, e, f, g, k].forEach((v, i) => (h[i] = (h[i] + v) >>> 0))
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, "0")).join("")
}

export interface ZipInput {
  name: string
  data: Uint8Array
}

/** DOS date of 1980-01-01, the fixed timestamp every `.codex` entry carries (docs/EXPORT_FORMAT.md). */
const DOS_DATE = (0 << 9) | (1 << 5) | 1
const UTF8_NAMES = 0x0800

/** A ZIP of stored entries: local headers, central directory, end record. */
export function buildZip(entries: ZipInput[]): Uint8Array {
  const encoder = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    const name = encoder.encode(entry.name)
    const crc = crc32(entry.data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, UTF8_NAMES, true)
    local.setUint16(12, DOS_DATE, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, entry.data.length, true)
    local.setUint32(22, entry.data.length, true)
    local.setUint16(26, name.length, true)
    const central = new DataView(new ArrayBuffer(46))
    central.setUint32(0, 0x02014b50, true)
    central.setUint16(4, 20, true)
    central.setUint16(6, 20, true)
    central.setUint16(8, UTF8_NAMES, true)
    central.setUint16(14, DOS_DATE, true)
    central.setUint32(16, crc, true)
    central.setUint32(20, entry.data.length, true)
    central.setUint32(24, entry.data.length, true)
    central.setUint16(28, name.length, true)
    central.setUint32(42, offset, true)
    locals.push(new Uint8Array(local.buffer), name, entry.data)
    centrals.push(new Uint8Array(central.buffer), name)
    offset += 30 + name.length + entry.data.length
  }
  const directorySize = centrals.reduce((sum, part) => sum + part.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, entries.length, true)
  end.setUint16(10, entries.length, true)
  end.setUint32(12, directorySize, true)
  end.setUint32(16, offset, true)
  const parts = [...locals, ...centrals, new Uint8Array(end.buffer)]
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

interface CentralEntry {
  name: string
  method: number
  compressedSize: number
  size: number
  headerOffset: number
  next: number
}

function findDirectory(view: DataView): { offset: number; size: number } | null {
  const last = Math.max(0, view.byteLength - 22 - 0xffff)
  for (let i = view.byteLength - 22; i >= last; i--) {
    if (view.getUint32(i, true) !== 0x06054b50) continue
    const size = view.getUint32(i + 12, true)
    const offset = view.getUint32(i + 16, true)
    return offset + size <= view.byteLength ? { offset, size } : null
  }
  return null
}

function centralEntry(view: DataView, bytes: Uint8Array, pos: number): CentralEntry {
  const nameLength = view.getUint16(pos + 28, true)
  return {
    method: view.getUint16(pos + 10, true),
    compressedSize: view.getUint32(pos + 20, true),
    size: view.getUint32(pos + 24, true),
    headerOffset: view.getUint32(pos + 42, true),
    name: new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLength)),
    next: pos + 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true),
  }
}

async function entryText(view: DataView, bytes: Uint8Array, entry: CentralEntry): Promise<string | null> {
  const at = entry.headerOffset
  if (at + 30 > bytes.length || view.getUint32(at, true) !== 0x04034b50) return null
  const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true)
  const data = bytes.slice(start, start + entry.compressedSize)
  if (entry.method === 0) return new TextDecoder().decode(data)
  if (entry.method !== 8) return null
  try {
    return await new Response(new Response(data).body?.pipeThrough(new DecompressionStream("deflate-raw"))).text()
  } catch {
    return null
  }
}

export interface ZipDocs {
  names: string[]
  docs: Record<string, string>
}

/**
 * The entry names of a ZIP and the text of the entries `wanted` picks (stored or deflated, as the backend writes them);
 * null when the bytes are not a ZIP. The frontend's own reader (`features/data/archive/zip-reader.ts`) is a feature
 * internal, and this one also runs in the Node mock server.
 */
export async function readZipDocs(bytes: Uint8Array, wanted: (name: string, size: number) => boolean): Promise<ZipDocs | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const directory = findDirectory(view)
  if (!directory) return null
  const names: string[] = []
  const docs: Record<string, string> = {}
  const end = directory.offset + directory.size
  for (let pos = directory.offset; pos + 46 <= end && view.getUint32(pos, true) === 0x02014b50; ) {
    const entry = centralEntry(view, bytes, pos)
    names.push(entry.name)
    const text = wanted(entry.name, entry.size) ? await entryText(view, bytes, entry) : null
    if (text !== null) docs[entry.name] = text
    pos = entry.next
  }
  return { names, docs }
}
