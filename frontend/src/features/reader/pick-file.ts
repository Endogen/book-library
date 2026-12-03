import type { BookFileMeta } from "@/lib/api/schemas"
import { isReadableKind } from "@/lib/readable-kinds"

/** Which file to open: `?file=`, else the one read last, else the only readable one; null means "ask". */
export function pickFile(files: readonly BookFileMeta[], requested: string | null, remembered: string | null): BookFileMeta | null {
  const byId = (id: string | null) => files.find((f) => f.id === id) ?? null
  const readable = files.filter((f) => isReadableKind(f.kind))
  return byId(requested) ?? byId(remembered) ?? (readable.length === 1 ? readable[0] : files.length === 1 ? files[0] : null)
}
