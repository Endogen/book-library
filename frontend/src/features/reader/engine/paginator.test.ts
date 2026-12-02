import { describe, expect, it } from "vitest"
import { pageOfAnchor, paginate, searchBlocks, type Fragment, type Page, type PageMeasurer } from "./paginator"
import { unitsOf, type Block } from "./text-model"

/** A page that holds `capacity` lines; five words make a line, a heading takes two lines. */
function fakeMeasurer(blocks: readonly Block[], capacity: number): PageMeasurer {
  let used = 0
  const cost = (f: Fragment) => (blocks[f.block].kind === "p" ? Math.ceil((f.to - f.from) / 5) : 2)
  return {
    isEmpty: () => used === 0,
    probe: (f) => used + cost(f) <= capacity,
    commit: (f) => void (used += cost(f)),
    reset: () => void (used = 0),
  }
}

const words = (n: number, prefix = "w") => Array.from({ length: n }, (_, i) => ({ text: `${prefix}${i}`, sp: i > 0 }))
const p = (n: number): Block => ({ kind: "p", tokens: words(n) })
const h = (): Block => ({ kind: "h2", tokens: words(2, "h") })
const all = (blocks: Block[], capacity: number): Page[] => [...paginate(blocks, fakeMeasurer(blocks, capacity))]

/** Every unit of every block appears exactly once and in order. */
function expectCovers(blocks: Block[], pages: Page[]) {
  const seen = pages.flatMap((pg) => pg.fragments)
  const next = new Array<number>(blocks.length).fill(0)
  for (const f of seen) {
    expect(f.from).toBe(next[f.block])
    next[f.block] = f.to
  }
  blocks.forEach((b, i) => expect(next[i]).toBe(unitsOf(b)))
  const order = seen.map((f) => f.block)
  expect(order).toEqual([...order].sort((a, b) => a - b))
}

describe("paginate", () => {
  it("puts short blocks together on one page", () => {
    const blocks = [p(10), p(10)]
    const pages = all(blocks, 10)
    expect(pages).toHaveLength(1)
    expect(pages[0].fragments).toHaveLength(2)
    expect(pages[0].anchor).toBe(0)
  })

  it("splits a long paragraph at word boundaries across pages", () => {
    const blocks = [p(60)] // 12 lines
    const pages = all(blocks, 5) // 25 words per page
    expect(pages.map((pg) => pg.fragments[0].to - pg.fragments[0].from)).toEqual([25, 25, 10])
    expectCovers(blocks, pages)
  })

  it("moves a heading that would end a page to the next one", () => {
    const blocks = [p(20), h(), p(20)] // 4 lines + 2 + 4
    const pages = all(blocks, 6)
    expect(pages[0].fragments.map((f) => f.block)).toEqual([0])
    expect(pages[1].fragments[0].block).toBe(1)
    expectCovers(blocks, pages)
  })

  it("keeps a heading on a page that also holds text after it", () => {
    const blocks = [h(), p(10)]
    const pages = all(blocks, 6)
    expect(pages).toHaveLength(1)
  })

  it("always makes progress even when nothing fits", () => {
    const blocks = [p(7), h(), p(3)]
    const pages = all(blocks, 0)
    expectCovers(blocks, pages)
    expect(pages.length).toBeGreaterThanOrEqual(3)
  })

  it("assigns increasing anchors that equal the first unit on each page", () => {
    const blocks = [p(30), p(30)]
    const pages = all(blocks, 4)
    const anchors = pages.map((pg) => pg.anchor)
    expect(anchors[0]).toBe(0)
    expect(anchors).toEqual([...anchors].sort((a, b) => a - b))
    expect(new Set(anchors).size).toBe(anchors.length)
    expect(pages.at(-1)!.fragments.at(-1)!.to).toBe(30)
  })

  it("yields nothing for an empty document", () => {
    expect(all([], 5)).toEqual([])
  })

  it("can be consumed lazily, one page at a time", () => {
    const blocks = [p(500)]
    const it = paginate(blocks, fakeMeasurer(blocks, 5))
    expect(it.next().value).toMatchObject({ anchor: 0 })
    expect(it.next().value).toMatchObject({ anchor: 25 })
  })
})

describe("pageOfAnchor", () => {
  const pages: Page[] = [0, 25, 50, 80].map((anchor) => ({ anchor, fragments: [] }))
  it("finds the page containing a unit", () => {
    expect(pageOfAnchor(pages, 0)).toBe(0)
    expect(pageOfAnchor(pages, 24)).toBe(0)
    expect(pageOfAnchor(pages, 25)).toBe(1)
    expect(pageOfAnchor(pages, 79)).toBe(2)
    expect(pageOfAnchor(pages, 9999)).toBe(3)
  })
})

describe("searchBlocks", () => {
  const blocks: Block[] = [
    { kind: "p", tokens: [..."the quiet town slept".split(" ")].map((text, i) => ({ text, sp: i > 0 })) },
    { kind: "p", tokens: [..."a Quiet night, quietly".split(" ")].map((text, i) => ({ text, sp: i > 0 })) },
  ]
  it("finds case-insensitive hits with the anchor of the word that holds them", () => {
    const hits = searchBlocks(blocks, "quiet")
    expect(hits.map((x) => x.anchor)).toEqual([1, 5, 7])
    expect(hits[0].snippet).toContain("quiet town")
  })
  it("ignores one-letter queries and respects the limit", () => {
    expect(searchBlocks(blocks, "q")).toEqual([])
    expect(searchBlocks(blocks, "quiet", 2)).toHaveLength(2)
  })
})
