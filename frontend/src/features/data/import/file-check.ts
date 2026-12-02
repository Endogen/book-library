import { formatBytes } from "@/lib/format"

export type ImportKind = "codex" | "csv"

export type FileCheck = { ok: true; warning?: string } | { ok: false; error: string }

const EXTENSIONS: Record<ImportKind, readonly string[]> = { codex: [".codex", ".zip"], csv: [".csv"] }
const KIND_LABEL: Record<ImportKind, string> = { codex: "a .codex archive", csv: "a .csv file" }

/** The server's default `BOOKLIB_MAX_UPLOAD_MB`; an operator may raise it, so this only warns. */
export const DEFAULT_SERVER_LIMIT_BYTES = 200 * 1024 * 1024

export function checkImportFile(file: Pick<File, "name" | "size">, kind: ImportKind): FileCheck {
  const name = file.name.toLowerCase()
  if (!EXTENSIONS[kind].some((ext) => name.endsWith(ext))) {
    return { ok: false, error: `${file.name} is not ${KIND_LABEL[kind]}. Choose a file ending in ${EXTENSIONS[kind].join(" or ")}.` }
  }
  if (file.size === 0) return { ok: false, error: `${file.name} is empty.` }
  if (file.size > DEFAULT_SERVER_LIMIT_BYTES) {
    return {
      ok: true,
      warning: `${formatBytes(file.size)} is above the default server limit of 200 MB. If the upload is refused, raise BOOKLIB_MAX_UPLOAD_MB or use the command-line importer.`,
    }
  }
  return { ok: true }
}
