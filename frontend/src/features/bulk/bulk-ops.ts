import { pluralize } from "@/lib/format"

/** More books than this need the typed confirmation: a mis-click must not wipe a library. */
export const TYPED_CONFIRM_ABOVE = 10
export const CONFIRM_PHRASE = "DELETE"
/** Parallel requests per bulk action: fast enough, gentle on a small self-hosted server. */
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

/** The new tag list, or null when the edit changes nothing (skip the request). */
export function applyTagEdit(current: readonly string[], edit: { add?: readonly string[]; remove?: readonly string[] }): string[] | null {
  const removed = new Set((edit.remove ?? []).map((t) => t.toLowerCase()))
  const kept = current.filter((t) => !removed.has(t.toLowerCase()))
  const have = new Set(kept.map((t) => t.toLowerCase()))
  const next = [...kept]
  for (const tag of edit.add ?? []) {
    if (have.has(tag.toLowerCase())) continue
    have.add(tag.toLowerCase())
    next.push(tag)
  }
  const same = next.length === current.length && next.every((t, i) => t === current[i])
  return same ? null : next
}

export type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown }

/** Runs `fn` over `items` with at most `limit` in flight. Never rejects; results keep input order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<Settled<R>[]> {
  const results: Settled<R>[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      try {
        results[index] = { ok: true, value: await fn(items[index], index) }
      } catch (error) {
        results[index] = { ok: false, error }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Unknown error")

/** `verbPast` leads the success message ("Deleted 3 books."); `verbDone` fills the failure one ("could not be deleted"). */
export function summariseOutcome(verbPast: string, verbDone: string, results: readonly Settled<unknown>[]): { ok: boolean; message: string } {
  const failed = results.filter((r): r is { ok: false; error: unknown } => !r.ok)
  if (failed.length === 0) return { ok: true, message: `${verbPast} ${pluralize(results.length, "book")}.` }
  return {
    ok: false,
    message: `${failed.length} of ${pluralize(results.length, "book")} could not be ${verbDone}: ${messageOf(failed[0].error)}`,
  }
}
