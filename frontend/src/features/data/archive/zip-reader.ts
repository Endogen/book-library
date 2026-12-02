/**
 * A deliberately small ZIP reader: just enough to look inside a `.codex` file in the browser (its manifest,
 * `books.jsonl`, cover images) without uploading it. Reads only the central directory plus the entries asked for
 * through `Blob.slice`, so a multi-GB archive is never loaded whole. ZIP64 and encryption are not supported
 * (the backend writes neither); unsupported input yields `null`, never an exception.
 */
const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const EOCD_MIN = 22
const MAX_COMMENT = 0xffff

export interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  size: number
  headerOffset: number
}

async function bytesOf(blob: Blob): Promise<DataView> {
  return new DataView(await blob.arrayBuffer())
}

async function findDirectory(blob: Blob): Promise<{ offset: number; size: number } | null> {
  const tailStart = Math.max(0, blob.size - (EOCD_MIN + MAX_COMMENT))
  const view = await bytesOf(blob.slice(tailStart))
  for (let i = view.byteLength - EOCD_MIN; i >= 0; i--) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      const size = view.getUint32(i + 12, true)
      const offset = view.getUint32(i + 16, true)
      return size === 0xffffffff || offset === 0xffffffff ? null : { offset, size }
    }
  }
  return null
}

function parseDirectory(view: DataView): ZipEntry[] {
  const entries: ZipEntry[] = []
  const decoder = new TextDecoder()
  let pos = 0
  while (pos + 46 <= view.byteLength && view.getUint32(pos, true) === CENTRAL_SIGNATURE) {
    const nameLength = view.getUint16(pos + 28, true)
    const extraLength = view.getUint16(pos + 30, true)
    const commentLength = view.getUint16(pos + 32, true)
    entries.push({
      method: view.getUint16(pos + 10, true),
      compressedSize: view.getUint32(pos + 20, true),
      size: view.getUint32(pos + 24, true),
      headerOffset: view.getUint32(pos + 42, true),
      name: decoder.decode(new Uint8Array(view.buffer, view.byteOffset + pos + 46, nameLength)),
    })
    pos += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

export async function listEntries(blob: Blob): Promise<ZipEntry[] | null> {
  try {
    const directory = await findDirectory(blob)
    if (!directory) return null
    return parseDirectory(await bytesOf(blob.slice(directory.offset, directory.offset + directory.size)))
  } catch {
    return null
  }
}

async function inflateRaw(data: Blob): Promise<Blob> {
  // Via bytes rather than Blob.stream(): deflated entries are small (JSON, text), and this works in every runtime.
  const compressed = new Uint8Array(await data.arrayBuffer())
  const stream = new Response(compressed).body?.pipeThrough(new DecompressionStream("deflate-raw"))
  return new Blob([await new Response(stream).arrayBuffer()])
}

/** The (decompressed) bytes of one entry, or null when it is absent or uses an unsupported method. */
export async function readEntry(blob: Blob, entry: ZipEntry): Promise<Blob | null> {
  try {
    const header = await bytesOf(blob.slice(entry.headerOffset, entry.headerOffset + 30))
    if (header.getUint32(0, true) !== LOCAL_SIGNATURE) return null
    const start = entry.headerOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true)
    const data = blob.slice(start, start + entry.compressedSize)
    if (entry.method === 0) return data
    return entry.method === 8 ? await inflateRaw(data) : null
  } catch {
    return null
  }
}

export async function readText(blob: Blob, entry: ZipEntry): Promise<string | null> {
  const data = await readEntry(blob, entry)
  return data ? data.text() : null
}
