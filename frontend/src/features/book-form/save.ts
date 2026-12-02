import type { QueryClient } from "@tanstack/react-query"
import { qk } from "@/lib/api/keys"
import { booksApi, lookupApi } from "@/lib/api/resources"
import { bookSchema, imageUploadSchema, type Book, type BookInput, type BookPatch } from "@/lib/api/schemas"
import { uploadFile } from "@/lib/upload"
import type { CoverState } from "./cover"
import type { QueuedFile } from "./files-section"
import { diffPayload, toPayload, type BookFormValues } from "./model"

export interface CreateResult {
  book: Book
  /** Names of digital copies that could not be attached (the book itself exists). */
  fileFailures: string[]
  /** The provider cover could not be downloaded by the server. */
  coverMissing: boolean
}

export interface SaveProgress {
  (step: "cover" | "book" | "files", detail?: { fraction?: number | null; name?: string }): void
}

async function refresh(qc: QueryClient, book: Book): Promise<void> {
  qc.setQueryData(qk.books.detail(book.id), book)
  await Promise.all([qc.invalidateQueries({ queryKey: qk.books.all }), qc.invalidateQueries({ queryKey: qk.facets })])
}

/** Creates the book with the cover route that fits the cover kind, then attaches queued digital copies. */
export async function createBookFromForm(
  qc: QueryClient,
  values: BookFormValues,
  cover: CoverState,
  files: QueuedFile[],
  opts: { metadataSource?: string | null; progress?: SaveProgress; signal?: AbortSignal } = {},
): Promise<CreateResult> {
  const { progress, signal } = opts
  const payload: BookInput = { ...toPayload(values), ...(opts.metadataSource ? { metadata_source: opts.metadataSource } : {}) } as BookInput
  let book: Book
  if (cover.kind === "remote") {
    progress?.("book")
    const candidate = { title: payload.title, provider: cover.provider ?? opts.metadataSource ?? "manual", cover_url: cover.url, barcode: payload.barcode ?? null }
    book = await lookupApi.importCandidate(candidate as Parameters<typeof lookupApi.importCandidate>[0], payload)
  } else {
    let coverId: string | undefined
    if (cover.kind === "file") {
      progress?.("cover")
      const image = await uploadFile({ path: "/images", file: cover.blob, filename: cover.name, schema: imageUploadSchema, signal, onProgress: (p) => progress?.("cover", { fraction: p.fraction }) })
      coverId = image.id
    } else if (cover.kind === "existing") coverId = cover.imageId
    progress?.("book")
    book = await booksApi.create(coverId ? { ...payload, cover_image_id: coverId } : payload)
  }
  const fileFailures: string[] = []
  for (const queued of files) {
    progress?.("files", { name: queued.file.name, fraction: 0 })
    try {
      await uploadFile({ path: `/books/${book.id}/files`, file: queued.file, signal, onProgress: (p) => progress?.("files", { name: queued.file.name, fraction: p.fraction }) })
    } catch {
      fileFailures.push(queued.file.name)
    }
  }
  await refresh(qc, book)
  return { book, fileFailures, coverMissing: cover.kind === "remote" && !book.cover_image_id }
}

/** PATCHes only what changed and applies a changed cover. Returns the updated book. */
export async function updateBookFromForm(
  qc: QueryClient,
  book: Book,
  before: BookFormValues,
  after: BookFormValues,
  cover: { before: CoverState; after: CoverState },
  opts: { progress?: SaveProgress; signal?: AbortSignal } = {},
): Promise<Book> {
  const patch: BookPatch = diffPayload(before, after)
  const removed = cover.after.kind === "none" && cover.before.kind !== "none"
  if (removed) patch.cover_image_id = null
  let current = Object.keys(patch).length > 0 ? await booksApi.update(book.id, patch) : book
  if (cover.after.kind === "file") {
    opts.progress?.("cover")
    current = await uploadFile({ path: `/books/${book.id}/cover`, file: cover.after.blob, filename: cover.after.name, schema: bookSchema, signal: opts.signal, onProgress: (p) => opts.progress?.("cover", { fraction: p.fraction }) })
  } else if (cover.after.kind === "remote") {
    opts.progress?.("cover")
    current = await booksApi.coverFromUrl(book.id, cover.after.url)
  }
  await refresh(qc, current)
  return current
}
