import { pluralize } from "@/lib/format"

/** More books than this need the typed confirmation: a mis-click must not wipe a library. */
export const TYPED_CONFIRM_ABOVE = 10
export const CONFIRM_PHRASE = "DELETE"
/** Parallel requests where there is no bulk route (the list view's CSV export): fast enough, gentle on a small self-hosted server. */
export const BULK_CONCURRENCY = 6

export function deletePolicy(count: number): { requiresTyping: boolean; phrase: string } {
  return { requiresTyping: count > TYPED_CONFIRM_ABOVE, phrase: CONFIRM_PHRASE }
}

/** "a, B,, a" -> ["a", "B"]: trimmed, blank-free, de-duplicated ignoring case. */
export function parseTagInput(raw: string): string[] {
  const seen = new Set<string>()
  const tags: string[] = []
  for (const part of raw.split(",")) {
    const tag = part.trim()
    const key = tag.toLowerCase()
    if (tag && !seen.has(key)) {
      seen.add(key)
      tags.push(tag)
    }
  }
  return tags
}

export type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown }

export const abortError = () => new DOMException("The operation was cancelled.", "AbortError")

/** Settles with an AbortError the moment `signal` fires, whatever `work` is still doing (its result is dropped). */
export function raceAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal.addEventListener("abort", onAbort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort))
  })
}

/**
 * Runs `fn` over `items` with at most `limit` in flight. Results keep input order and a failing item never rejects the
 * run. With a `signal`, nothing new is started once it aborts and the run rejects with an AbortError.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>, signal?: AbortSignal): Promise<Settled<R>[]> {
  const results: Settled<R>[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length && !signal?.aborted) {
      const index = next++
      try {
        results[index] = { ok: true, value: await fn(items[index], index) }
      } catch (error) {
        results[index] = { ok: false, error }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  if (signal?.aborted) throw abortError()
  return results
}

/** Ids per bulk request: the API's limit (`MAX_BULK_IDS` in `services/book_bulk.py`); each request is one transaction. */
export const MAX_BULK_IDS = 10_000

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const parts: T[][] = []
  for (let i = 0; i < items.length; i += size) parts.push(items.slice(i, i + size))
  return parts
}

/** Sends `ids` in API-sized parts, one after another (each part is one transaction), and returns every reply. */
export async function inBulkParts<R>(ids: readonly string[], send: (part: string[]) => Promise<R>): Promise<R[]> {
  const replies: R[] = []
  for (const part of chunk(ids, MAX_BULK_IDS)) replies.push(await send(part))
  return replies
}

export interface TagTotals {
  changed: number
  unchanged: number
  missing: number
}

export function sumTagReplies(replies: readonly { changed: number; unchanged: number; missing: readonly string[] }[]): TagTotals {
  return replies.reduce((sum, r) => ({ changed: sum.changed + r.changed, unchanged: sum.unchanged + r.unchanged, missing: sum.missing + r.missing.length }), { changed: 0, unchanged: 0, missing: 0 })
}

const gone = (missing: number) => (missing ? ` ${pluralize(missing, "book")} no longer existed.` : "")

/** "Tagged 3 books. 2 already matched." A book deleted meanwhile is mentioned, not a failure: nothing is left to retry. */
export function describeTagTotals(verbPast: string, totals: TagTotals): string {
  const matched = totals.unchanged ? ` ${totals.unchanged} already matched.` : ""
  return `${verbPast} ${pluralize(totals.changed, "book")}.${matched}${gone(totals.missing)}`
}

export function describeDeleteTotals(deleted: number, missing: number): string {
  return `Deleted ${pluralize(deleted, "book")}.${gone(missing)}`
}
