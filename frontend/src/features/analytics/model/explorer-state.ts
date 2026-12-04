/**
 * Explorer state: the point-and-click query (measures, group-by, split-by, filter, grain, sort, limit, compare, chart
 * type) <-> `AnalyticsQuery` <-> URL, plus the smart chart-type chooser. `toQuery` yields exactly the JSON an AI agent
 * would send through MCP, so the "view query JSON" panel doubles as documentation.
 */
import {
  COMPARE_MODES,
  TIME_GRAINS,
  WIDGET_TYPES,
  emptyGroup,
  type AnalyticsCatalog,
  type AnalyticsQuery,
  type CompareMode,
  type DateRange,
  type FilterGroup,
  type SortSpec,
  type TimeGrain,
  type WidgetType,
} from "@/lib/api/schemas/analytics"
import { GROUP_PARAM, parseGroup, serializeGroup } from "@/lib/filters/group"
import { prune } from "./filter-model"
import { rangeFromParam, rangeToParam } from "./view-state"

export type ChartType = Exclude<WidgetType, "insight" | "text">
export const CHART_TYPES = WIDGET_TYPES.filter((t): t is ChartType => t !== "insight" && t !== "text")
export type ChartChoice = ChartType | "auto"

/** The explorer chart a widget opens as; a KPI tile (and the widgets without a query) leave the choice to the explorer. */
export const chartChoiceFor = (type: WidgetType): ChartChoice => CHART_TYPES.find((t) => t === type && t !== "kpi") ?? "auto"

export const MAX_GROUP = 2
export const MAX_DIMENSIONS = 3

export interface ExplorerState {
  measures: string[]
  /** Group-by dimensions (the first is the category axis). */
  group: string[]
  /** Split-by dimension: becomes the series (stacked / grouped / multi-line). */
  split: string | null
  filter: FilterGroup
  range: DateRange | null
  dateField: string
  grain: TimeGrain | null
  sort: SortSpec | null
  limit: number | null
  compare: CompareMode | null
  chart: ChartChoice
  stacked: boolean
}

export const defaultExplorerState = (): ExplorerState => ({
  measures: ["books"],
  group: ["category"],
  split: null,
  filter: emptyGroup(),
  range: null,
  dateField: "added_at",
  grain: null,
  sort: null,
  limit: 15,
  compare: null,
  chart: "auto",
  stacked: false,
})

export const dimensionsOf = (s: ExplorerState): string[] => [...s.group, ...(s.split ? [s.split] : [])].slice(0, MAX_DIMENSIONS)

function rangeFields(s: ExplorerState): Partial<AnalyticsQuery> {
  if (!s.range) return {}
  return {
    date_range: s.range,
    ...(s.dateField !== "added_at" ? { date_field: s.dateField } : {}),
    ...(s.compare && s.range !== "all" ? { compare: s.compare } : {}),
  }
}

/** The query sent to the engine for this state. */
export function toQuery(s: ExplorerState): AnalyticsQuery {
  return {
    measures: s.measures.length ? s.measures : ["books"],
    dimensions: dimensionsOf(s),
    filter: prune(s.filter),
    ...rangeFields(s),
    ...(s.grain ? { time_grain: s.grain } : {}),
    ...(s.sort ? { sort: [{ by: s.sort.by, dir: s.sort.dir ?? "desc" }] } : {}),
    ...(s.limit ? { limit: s.limit } : {}),
  }
}

function dimensionFields(dims: string[]): Pick<ExplorerState, "group" | "split"> {
  return { group: dims.slice(0, MAX_GROUP), split: dims[MAX_GROUP] ?? null }
}

/** Inverse of `toQuery` (explorer opened from a widget or an MCP-style JSON). */
export function fromQuery(q: AnalyticsQuery): ExplorerState {
  const base = defaultExplorerState()
  const present = <T,>(value: T | null | undefined, fallback: T): T => value ?? fallback
  return {
    ...base,
    ...dimensionFields(q.dimensions ?? []),
    measures: q.measures?.length ? q.measures : base.measures,
    filter: present(q.filter, base.filter),
    range: present(q.date_range, null),
    dateField: present(q.date_field, base.dateField),
    grain: present(q.time_grain, null),
    sort: present(q.sort?.[0], null),
    limit: present(q.limit, null),
    compare: present(q.compare, null),
  }
}

/* ------------------------------------------------------------------- URL */

const csv = (raw: string | null): string[] => (raw ? raw.split(",").filter(Boolean) : [])
const inList = <T extends string>(list: readonly T[], raw: string | null): T | null => (raw && (list as readonly string[]).includes(raw) ? (raw as T) : null)

function parseSort(raw: string | null): SortSpec | null {
  if (!raw) return null
  const [by, dir] = raw.split(":")
  return by ? { by, dir: dir === "asc" ? "asc" : "desc" } : null
}

function parseLimit(raw: string | null): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 && n <= 1000 ? n : null
}

export function parseExplorer(params: URLSearchParams): ExplorerState {
  const base = defaultExplorerState()
  const hasQuery = ["m", "g", "s", GROUP_PARAM, "range", "limit", "t"].some((k) => params.has(k))
  if (!hasQuery) return base
  const group = csv(params.get("g")).slice(0, MAX_GROUP)
  return {
    measures: csv(params.get("m")).length ? csv(params.get("m")) : base.measures,
    group,
    split: group.length > 0 ? params.get("s") || null : null,
    filter: parseGroup(params.get(GROUP_PARAM)),
    range: rangeFromParam(params.get("range")),
    dateField: params.get("df") || base.dateField,
    grain: inList(TIME_GRAINS, params.get("grain")),
    sort: parseSort(params.get("sort")),
    limit: params.has("limit") ? parseLimit(params.get("limit")) : null,
    compare: inList(COMPARE_MODES, params.get("cmp")),
    chart: inList(CHART_TYPES, params.get("t")) ?? "auto",
    stacked: params.get("st") === "1",
  }
}

/** Writes only what is set so shared links stay short; `m` is always written (it marks a non-default explorer). */
export function serializeExplorer(s: ExplorerState): URLSearchParams {
  const p = new URLSearchParams()
  const set = (k: string, v: string | null) => v && p.set(k, v)
  p.set("m", s.measures.join(","))
  set("g", s.group.join(",") || null)
  set("s", s.split)
  set(GROUP_PARAM, serializeGroup(s.filter))
  set("range", rangeToParam(s.range))
  set("df", s.dateField !== "added_at" ? s.dateField : null)
  set("grain", s.grain)
  set("sort", s.sort ? `${s.sort.by}:${s.sort.dir ?? "desc"}` : null)
  set("limit", s.limit ? String(s.limit) : null)
  set("cmp", s.compare)
  set("t", s.chart === "auto" ? null : s.chart)
  set("st", s.stacked ? "1" : null)
  return p
}

/* --------------------------------------------------------- chart chooser */

interface ShapeRule {
  dimensions: [number, number]
  measures: [number, number]
  first_dimension?: string | null
}

const within = (n: number, [lo, hi]: [number, number]) => n >= lo && n <= hi

function firstDimensionOk(rule: ShapeRule, type: string | undefined): boolean {
  if (!rule.first_dimension) return true
  return (rule.first_dimension === "temporal" && type === "temporal") || (rule.first_dimension === "bucketed" && type === "numeric")
}

/** Chart types the engine's widget rules accept for this query shape (drives the type switcher). */
export function validTypes(s: ExplorerState, catalog: AnalyticsCatalog): Set<ChartType> {
  const dims = dimensionsOf(s)
  const firstType = catalog.dimensions.find((d) => d.key === dims[0])?.type
  const out = new Set<ChartType>()
  for (const type of CHART_TYPES) {
    const rule = catalog.widget_types[type] as ShapeRule | undefined
    if (rule && within(dims.length, rule.dimensions) && within(s.measures.length, rule.measures) && firstDimensionOk(rule, firstType)) out.add(type)
  }
  return out
}

const CYCLIC = /(_weekday|_month)$/

function chooseTwoDimensions(s: ExplorerState, catalog: AnalyticsCatalog): ChartType {
  const [a, b] = dimensionsOf(s).map((k) => catalog.dimensions.find((d) => d.key === k))
  if (a?.type === "temporal") return "line"
  const small = (d: typeof a) => !!d && (!!d.values?.length || CYCLIC.test(d.key))
  return small(a) && small(b) && s.measures.length === 1 ? "heatmap" : "column"
}

function chooseCategorical(s: ExplorerState, catalog: AnalyticsCatalog, rows: number | null): ChartType {
  if (s.measures.length >= 2) return rows !== null && rows >= 5 && units(s, catalog) > 1 ? "scatter" : "bar"
  const additive = catalog.measures.find((m) => m.key === s.measures[0])?.additive
  return rows !== null && rows <= 6 && additive ? "donut" : "bar"
}

function chooseOneDimension(s: ExplorerState, catalog: AnalyticsCatalog, rows: number | null): ChartType {
  const dim = catalog.dimensions.find((d) => d.key === s.group[0])
  if (dim?.type === "temporal") {
    const additive = catalog.measures.find((m) => m.key === s.measures[0])?.additive
    return s.measures.length === 1 && additive && !s.compare ? "area" : "line"
  }
  if (dim?.type === "numeric") return dim.key.startsWith("published_") ? "column" : "histogram"
  return chooseCategorical(s, catalog, rows)
}

const units = (s: ExplorerState, catalog: AnalyticsCatalog) => new Set(s.measures.map((k) => catalog.measures.find((m) => m.key === k)?.unit)).size

/** Smart default from the data shape: time -> area/line, buckets -> histogram, few shares -> donut, ... */
export function chooseChart(s: ExplorerState, catalog: AnalyticsCatalog, rows: number | null = null): ChartType {
  const dims = dimensionsOf(s)
  if (dims.length === 0) return s.measures.length === 1 ? "kpi" : "table"
  if (dims.length === 1) return chooseOneDimension(s, catalog, rows)
  return dims.length === 2 ? chooseTwoDimensions(s, catalog) : "table"
}

/** The chart actually drawn: the user's pick when the shape allows it, else the smart choice. */
export function effectiveChart(s: ExplorerState, catalog: AnalyticsCatalog, rows: number | null = null): ChartType {
  const valid = validTypes(s, catalog)
  if (s.chart !== "auto" && valid.has(s.chart)) return s.chart
  const smart = chooseChart(s, catalog, rows)
  return valid.has(smart) || valid.size === 0 ? smart : ([...valid][0] ?? "table")
}
