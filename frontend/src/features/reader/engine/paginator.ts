/**
 * Own paginator for text documents. It fills pages block by block, asking a `PageMeasurer`
 * (the real, hidden page box in the browser; a fake in tests) whether the next fragment still fits.
 * Long paragraphs are split at word boundaries by binary search, headings never end a page,
 * and the result is a generator so the driver can yield to the event loop between pages.
 */
import { ATOMIC_KINDS, HEADING_KINDS, unitOffsets, unitsOf, type Block } from "./text-model"

export interface Fragment {
  block: number
  /** Token range [from, to) of the block. */
  from: number
  to: number
}

export interface Page {
  fragments: Fragment[]
  /** Global unit index of the first unit on the page (position anchor). */
  anchor: number
}

export interface PageMeasurer {
  /** Does the current page hold nothing yet? */
  isEmpty(): boolean
  /** Would the fragment still fit on the current page? Does not keep it. */
  probe(fragment: Fragment): boolean
  /** Keep the fragment on the current page. */
  commit(fragment: Fragment): void
  /** Start a fresh page. */
  reset(): void
}

/** Largest `to` in (from, n) such that [from, to) fits, or `from` when not even one unit does. */
function bestFit(block: number, from: number, n: number, m: PageMeasurer): number {
  let lo = from
  let hi = n - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (m.probe({ block, from, to: mid })) lo = mid
    else hi = mid - 1
  }
  return lo
}

export function* paginate(blocks: readonly Block[], m: PageMeasurer): Generator<Page, void, undefined> {
  const starts = unitOffsets(blocks)
  let frags: Fragment[] = []
  m.reset()

  const add = (f: Fragment) => {
    m.commit(f)
    frags.push(f)
  }
  const close = (): Page => {
    let carry: Fragment | null = null
    const last = frags[frags.length - 1]
    // A heading alone at the foot of a page belongs with the text that follows it.
    if (frags.length > 1 && HEADING_KINDS.has(blocks[last.block].kind)) carry = frags.pop() ?? null
    const first = frags[0]
    const page: Page = { fragments: frags, anchor: starts[first.block] + first.from }
    frags = []
    m.reset()
    if (carry) add(carry)
    return page
  }

  for (let b = 0; b < blocks.length; b++) {
    const n = unitsOf(blocks[b])
    const atomic = ATOMIC_KINDS.has(blocks[b].kind)
    let from = 0
    while (from < n) {
      const whole = { block: b, from, to: n }
      if (m.probe(whole)) {
        add(whole)
        break
      }
      const fit = atomic ? from : bestFit(b, from, n, m)
      if (fit > from) {
        add({ block: b, from, to: fit })
        from = fit
      } else if (m.isEmpty()) {
        // Even an empty page cannot hold it: place it anyway so the loop always progresses.
        const to = atomic ? n : from + 1
        add({ block: b, from, to })
        from = to
      }
      yield close()
    }
  }
  if (frags.length > 0) yield close()
}

/** Index of the page that contains the unit at `anchor` (the last page starting at or before it). */
export function pageOfAnchor(pages: readonly Page[], anchor: number): number {
  let lo = 0
  let hi = pages.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (pages[mid].anchor <= anchor) lo = mid
    else hi = mid - 1
  }
  return Math.max(0, lo)
}

/** Global unit index of a block's first unit within the page list (for TOC entries). */
export function anchorOfBlock(blocks: readonly Block[], block: number): number {
  return unitOffsets(blocks)[block] ?? 0
}

export interface TextHit {
  anchor: number
  snippet: string
}

/** Case-insensitive literal search over the block texts; returns anchors of the first unit of each hit. */
export function searchBlocks(blocks: readonly Block[], query: string, limit = 200): TextHit[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const starts = unitOffsets(blocks)
  const hits: TextHit[] = []
  for (let b = 0; b < blocks.length && hits.length < limit; b++) {
    const words = blocks[b].tokens.map((t) => t.text)
    const text = words.join(" ")
    const lower = text.toLowerCase()
    // Character offset at which each word starts, to translate a match back to a word index.
    const offsets: number[] = []
    let at = 0
    for (const w of words) {
      offsets.push(at)
      at += w.length + 1
    }
    for (let i = lower.indexOf(q); i >= 0 && hits.length < limit; i = lower.indexOf(q, i + q.length)) {
      let word = offsets.findIndex((o, k) => o <= i && (offsets[k + 1] ?? Infinity) > i)
      if (word < 0) word = 0
      hits.push({ anchor: starts[b] + word, snippet: text.slice(Math.max(0, i - 28), i + q.length + 40) })
    }
  }
  return hits
}
