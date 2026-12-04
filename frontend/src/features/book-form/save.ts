import type { QueryClient } from "@tanstack/react-query"
import { qk } from "@/lib/api/keys"
import { booksApi, lookupApi } from "@/lib/api/resources"
import { bookSchema, imageUploadSchema, type Book, type BookInput, type BookPatch, type CandidateToImport } from "@/lib/api/schemas"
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

interface StepOptions {
  metadataSource?: string | null
  progress?: SaveProgress
  signal?: AbortSignal
}

/** Provider or pasted-address covers are fetched by the server, in the same call that creates the book. */
function importWithRemoteCover(payload: BookInput, cover: Extract<CoverState, { kind: "remote" }>, opts: StepOptions): Promise<Book> {
  opts.progress?.("book")
  const candidate: CandidateToImport = { title: payload.title, provider: cover.provider ?? opts.metadataSource ?? "manual", cover_url: cover.url, barcode: payload.barcode ?? null }
  return lookupApi.importCandidate(candidate, payload)
}

async function coverIdOf(cover: CoverState, opts: StepOptions): Promise<string | undefined> {
  if (cover.kind === "existing") return cover.imageId
  if (cover.kind !== "file") return undefined
  opts.progress?.("cover")
  const image = await uploadFile({ path: "/images", file: cover.blob, filename: cover.name, schema: imageUploadSchema, signal: opts.signal, onProgress: (p) => opts.progress?.("cover", { fraction: p.fraction }) })
  return image.id
}

async function createWithCover(payload: BookInput, cover: CoverState, opts: StepOptions): Promise<Book> {
  if (cover.kind === "remote") return importWithRemoteCover(payload, cover, opts)
  const coverId = await coverIdOf(cover, opts)
  opts.progress?.("book")
  return booksApi.create(coverId ? { ...payload, cover_image_id: coverId } : payload)
}

/** Attaches the queued digital copies one by one; a failed file never undoes the book. */
async function attachFiles(book: Book, files: QueuedFile[], opts: StepOptions): Promise<string[]> {
  const failures: string[] = []
  for (const { file } of files) {
    opts.progress?.("files", { name: file.name, fraction: 0 })
    try {
      await uploadFile({ path: `/books/${book.id}/files`, file, signal: opts.signal, onProgress: (p) => opts.progress?.("files", { name: file.name, fraction: p.fraction }) })
    } catch {
      failures.push(file.name)
    }
  }
  return failures
}

/** Creates the book with the cover route that fits the cover kind, then attaches queued digital copies. */
export async function createBookFromForm(qc: QueryClient, values: BookFormValues, cover: CoverState, files: QueuedFile[], opts: StepOptions = {}): Promise<CreateResult> {
  const payload: BookInput = { ...toPayload(values), ...(opts.metadataSource ? { metadata_source: opts.metadataSource } : {}) }
  const book = await createWithCover(payload, cover, opts)
  const fileFailures = await attachFiles(book, files, opts)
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
