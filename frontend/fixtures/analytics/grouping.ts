/**
 * How the mock groups books into result rows: cells per dimension, ordering, gap filling and the row limit. A port
 * of the backend's `groupings.py`, `compiler.py` (sorting) and `results.py` (gap filling); the parity test
 * `engine-live-contract.test.ts` keeps the two in step.
 */
import type { Book } from "../../src/lib/api/schemas"
import type { AnalyticsQuery, FilterCondition, FilterGroup, TimeGrain } from "../../src/lib/api/schemas/analytics.ts"
import { bucketDrill, bucketIndex, bucketLabel, type BucketScheme } from "./buckets.ts"
import { MEASURE_FNS, type DimensionDef, type Grouping, type Raw } from "./semantic.ts"
import { periodEnd, periodSeries, periodStart, type Window } from "./temporal.ts"

type Row = Record<string, unknown>
type Cond = FilterCondition

const MAX_DOMAIN = 1000
const MAX_SERIES_DOMAIN = 120
const MAX_FILLED_ROWS = 5000
export const UNKNOWN = "Unknown"

export interface Cell {
  label: string
  /** What the cell sorts by (enum position, bucket index, ISO date, number, text). */
  order: number | string
  drill: Cond[]
  /** The NULL group: sorts last in either direction. */
  unknown?: boolean
}

/** The per-query settings of one grouped dimension. */
export interface DimCtx {
  def: DimensionDef
  grain: TimeGrain
  scheme?: BucketScheme
  /** `date_range`, only on the dimension that is the query's `date_field`. */
  window: Window | null
}

const cond = (field: string, op: Cond["op"], value?: unknown): Cond => ({ field, op, value })
const eq = (def: DimensionDef, value: unknown, order: Cell["order"], label = String(value)): Cell => ({ label, order, drill: [cond(def.key, "eq", value)] })
const unknownCell = (key: string): Cell => ({ label: UNKNOWN, order: 0, unknown: true, drill: [cond(key, "is_null", null)] })

const CELLS: Record<Grouping, (ctx: DimCtx, value: Raw) => Cell> = {
  text: ({ def }, value) => eq(def, value, String(value)),
  enum: ({ def }, value) => eq(def, value, (def.values as string[]).indexOf(String(value)) >= 0 ? (def.values as string[]).indexOf(String(value)) : (def.values as string[]).length),
  bool: ({ def }, value) => eq(def, value, value ? 1 : 0, value ? "Yes" : "No"),
  part: ({ def }, value) => eq(def, value, Number(value), (def.values as string[])[Number(value) - 1]),
  series: ({ def }, value) => eq(def, def.series?.decimal ? String(value) : value, Number(value), `${value}${def.series?.suffix ?? ""}`),
  temporal: ({ def, grain }, value) => {
    const start = periodStart(String(value), grain)
    return { label: start, order: start, drill: [cond(def.key, "between", [start, periodEnd(start, grain)])] }
  },
  bucket: ({ def, scheme }, value) => {
    const index = bucketIndex(scheme as BucketScheme, Number(value))
    return { label: bucketLabel(scheme as BucketScheme, index), order: index, drill: bucketDrill(scheme as BucketScheme, index, def.key) }
  },
}

export function cellOf(ctx: DimCtx, value: Raw): Cell {
  return value === null || value === "" ? unknownCell(ctx.def.key) : CELLS[ctx.def.grouping](ctx, value)
}

/* ------------------------------------------------------------------- domains */

function temporalDomain(ctx: DimCtx, observed: Cell[]): Cell[] | null {
  const orders = observed.map((c) => String(c.order)).sort()
  const [from, to] = ctx.window ? [ctx.window.from, ctx.window.to] : [orders[0], orders.at(-1)]
  if (!from || !to) return null
  return periodSeries(from, to, ctx.grain, MAX_DOMAIN)?.map((p) => cellOf(ctx, p)) ?? null
}

function bucketDomain(ctx: DimCtx, observed: Cell[]): Cell[] | null {
  if (observed.length === 0) return null
  const indices = observed.map((c) => Number(c.order))
  const [first, last] = [Math.min(...indices), Math.max(...indices)]
  const scheme = ctx.scheme as BucketScheme
  return Array.from({ length: last - first + 1 }, (_, i) => first + i).map((index) => ({ label: bucketLabel(scheme, index), order: index, drill: bucketDrill(scheme, index, ctx.def.key) }))
}

function seriesDomain(ctx: DimCtx, observed: Cell[]): Cell[] | null {
  if (observed.length === 0) return null
  const values = observed.map((c) => Number(c.order))
  const step = ctx.def.series?.step ?? 1
  const [first, last] = [Math.min(...values), Math.max(...values)]
  const count = Math.floor((last - first) / step) + 1
  // Invented cells carry plain integers in their drill filter, observed ones the NUMERIC string (the backend does both).
  return count > MAX_SERIES_DOMAIN ? null : Array.from({ length: count }, (_, i) => ({ ...cellOf(ctx, first + i * step), drill: [cond(ctx.def.key, "eq", first + i * step)] }))
}

const DOMAINS: Partial<Record<Grouping, (ctx: DimCtx, observed: Cell[]) => Cell[] | null>> = {
  temporal: temporalDomain,
  bucket: bucketDomain,
  series: seriesDomain,
  part: (ctx) => (ctx.def.values as string[]).map((_, i) => cellOf(ctx, i + 1)),
}

/* -------------------------------------------------------------------- groups */

export interface Group {
  cells: Cell[]
  books: Book[]
}

const idOf = (cells: Cell[]) => JSON.stringify(cells.map((c) => c.label))

/** One cell tuple per combination of the book's values (a multi-value dimension fans the book out). */
function bookCombos(book: Book, ctxs: DimCtx[]): Cell[][] {
  return ctxs.reduce<Cell[][]>((combos, ctx) => {
    const raws = ctx.def.raw(book)
    const cells = [...new Map((raws.length ? raws : [null]).map((r) => cellOf(ctx, r)).map((c) => [c.label, c])).values()]
    return combos.flatMap((c) => cells.map((cell) => [...c, cell]))
  }, [[]])
}

export function groupBooks(books: Book[], ctxs: DimCtx[]): Map<string, Group> {
  const groups = new Map<string, Group>()
  if (ctxs.length === 0) return groups.set("[]", { cells: [], books })
  for (const book of books) {
    for (const cells of bookCombos(book, ctxs)) {
      const group = groups.get(idOf(cells)) ?? { cells, books: [] }
      group.books.push(book)
      groups.set(idOf(cells), group)
    }
  }
  return groups
}

/* ------------------------------------------------------------------- sorting */

interface SortItem {
  kind: "d" | "m"
  index: number
  desc: boolean
}

const ORDERED: ReadonlySet<Grouping> = new Set(["enum", "bucket", "temporal", "part", "series"])

/** The requested sort, else natural order; always completed by the remaining dimensions ascending (a deterministic tiebreak). */
function effectiveSort(query: AnalyticsQuery, ctxs: DimCtx[]): SortItem[] {
  const dims = query.dimensions ?? []
  const measures = query.measures ?? []
  const explicit: SortItem[] = (query.sort ?? []).map((s) => (dims.includes(s.by) ? { kind: "d", index: dims.indexOf(s.by), desc: s.dir === "desc" } : { kind: "m", index: measures.indexOf(s.by), desc: s.dir !== "asc" }))
  const natural: SortItem[] = [...ctxs.flatMap((c, i) => (ORDERED.has(c.def.grouping) ? [{ kind: "d" as const, index: i, desc: false }] : [])), { kind: "m", index: 0, desc: true }]
  const items = explicit.length ? explicit : natural
  const rest: SortItem[] = dims.flatMap((_, i) => (items.some((s) => s.kind === "d" && s.index === i) ? [] : [{ kind: "d" as const, index: i, desc: false }]))
  return [...items, ...rest]
}

interface Keyed {
  cells: Cell[]
  values: (number | null)[]
}

function sortValue(item: SortItem, row: Keyed): number | string | null {
  if (item.kind === "m") return row.values[item.index]
  const cell = row.cells[item.index]
  return cell.unknown ? null : cell.order
}

/** NULLs last whichever the direction, like the backend's `ORDER BY ... NULLS LAST`. */
function compareBy(items: SortItem[]) {
  return (a: Keyed, b: Keyed): number => {
    for (const item of items) {
      const [x, y] = [sortValue(item, a), sortValue(item, b)]
      if (x === y) continue
      if (x === null || y === null) return x === null ? 1 : -1
      return (x < y ? -1 : 1) * (item.desc ? -1 : 1)
    }
    return 0
  }
}

export interface Shaped {
  rows: Row[]
  drill: FilterGroup[]
  /** Row count before the limit: more than the limit means the result is truncated. */
  truncated: boolean
}

const keyed = (g: Group, measures: string[]): Keyed & { group: Group } => ({ group: g, cells: g.cells, values: measures.map((m) => MEASURE_FNS[m](g.books)) })

/* ---------------------------------------------------------------- gap filling */

const hasDomain = (ctx: DimCtx) => ctx.def.grouping in DOMAINS

function domainsOf(ctxs: DimCtx[], groups: Group[]): Map<number, Cell[]> {
  const domains = new Map<number, Cell[]>()
  ctxs.forEach((ctx, i) => {
    if (!hasDomain(ctx)) return
    const observed = groups.map((g) => g.cells[i])
    const domain = (DOMAINS[ctx.def.grouping] as NonNullable<(typeof DOMAINS)[Grouping]>)(ctx, observed.filter((c) => !c.unknown))
    if (domain) domains.set(i, observed.some((c) => c.unknown) ? [...domain, unknownCell(ctx.def.key)] : domain)
  })
  return domains
}

/** Observed combinations of the dimensions without a domain, times the product of the domains; null when too many. */
function fillCombos(ctxs: DimCtx[], groups: Group[], domains: Map<number, Cell[]>): Cell[][] | null {
  const free = ctxs.map((_, i) => i).filter((i) => !domains.has(i))
  const observed = free.length ? [...new Map(groups.map((g) => [idOf(free.map((i) => g.cells[i])), free.map((i) => g.cells[i])])).values()] : [[]]
  const size = [...domains.values()].reduce((n, d) => n * d.length, 1)
  if (observed.length * size > MAX_FILLED_ROWS) return null
  const filled = [...domains.keys()].sort((a, b) => a - b)
  const product = filled.reduce<Cell[][]>((combos, i) => combos.flatMap((c) => (domains.get(i) as Cell[]).map((cell) => [...c, cell])), [[]])
  return observed.flatMap((others) =>
    product.map((values) => {
      const cells: Cell[] = []
      free.forEach((i, p) => (cells[i] = others[p]))
      filled.forEach((i, p) => (cells[i] = values[p]))
      return cells
    }),
  )
}

function gapFill(groups: Group[], ctxs: DimCtx[], query: AnalyticsQuery): Group[] {
  const measures = query.measures ?? []
  const sortedByMeasure = (query.sort ?? []).some((s) => measures.includes(s.by))
  if (query.gap_fill === false || sortedByMeasure || ctxs.length === 0) return groups
  const domains = domainsOf(ctxs, groups)
  const combos = domains.size ? fillCombos(ctxs, groups, domains) : null
  if (!combos) return groups
  const known = new Set(groups.map((g) => idOf(g.cells)))
  return [...groups, ...combos.filter((cells) => !known.has(idOf(cells))).map((cells) => ({ cells, books: [] }))]
}

/* --------------------------------------------------------------------- shape */

/** Rows for one query over `books`: group, sort, cut at the limit, and (when not cut) gap fill. */
export function shapeRows(books: Book[], query: AnalyticsQuery, ctxs: DimCtx[]): Shaped {
  const measures = query.measures ?? []
  const limit = query.limit ?? 1000
  const order = compareBy(effectiveSort(query, ctxs))
  const sorted = [...groupBooks(books, ctxs).values()].map((g) => keyed(g, measures)).sort(order)
  const truncated = sorted.length > limit
  const kept = sorted.slice(0, limit).map((k) => k.group)
  const filled = truncated ? kept : gapFill(kept, ctxs, query)
  const final = filled === kept ? sorted.slice(0, limit) : filled.map((g) => keyed(g, measures)).sort(order)
  return {
    rows: final.map((k) => ({ ...Object.fromEntries(ctxs.map((c, i) => [c.def.key, k.cells[i].label])), ...Object.fromEntries(measures.map((m, i) => [m, k.values[i]])) })),
    drill: final.map((k) => ({ op: "and" as const, children: k.cells.flatMap((c) => c.drill) })),
    truncated,
  }
}
