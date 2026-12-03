import type { BookFileMeta } from "@/lib/api/schemas"
import type { DocumentSource } from "./types"
import { withBase } from "@/lib/base-path"

export const fileUrl = (id: string, download = false) => withBase(`/api/v1/files/${encodeURIComponent(id)}${download ? "?download=true" : ""}`)

export const READABLE_KINDS = ["epub", "pdf", "txt", "md"] as const
export const isReadableKind = (kind: string): boolean => (READABLE_KINDS as readonly string[]).includes(kind)

export class UnsupportedFormatError extends Error {
  constructor(kind: string) {
    super(`Online reading is not available for .${kind} files yet.`)
    this.name = "UnsupportedFormatError"
  }
}

async function readText(file: Pick<BookFileMeta, "id">): Promise<string> {
  for (const url of [`${fileUrl(file.id)}/text`, fileUrl(file.id)]) {
    const res = await fetch(url, { credentials: "include" })
    if (res.ok) return res.text()
  }
  throw new Error("The text of this file could not be loaded.")
}

/** Opens the right engine for a file. Heavy engines (epubjs, pdfjs) are imported only when needed. */
export async function openSource(file: Pick<BookFileMeta, "id" | "kind">): Promise<DocumentSource> {
  switch (file.kind) {
    case "txt":
    case "md": {
      const { TextSource } = await import("./text-source")
      return new TextSource(await readText(file), file.kind === "md")
    }
    case "epub": {
      const { EpubSource } = await import("./epub-source")
      return EpubSource.open(fileUrl(file.id))
    }
    case "pdf": {
      const { PdfSource } = await import("./pdf-source")
      return PdfSource.open(fileUrl(file.id))
    }
    default:
      throw new UnsupportedFormatError(file.kind)
  }
}
