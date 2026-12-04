/**
 * Dashboard view state <-> URL: global filter (`f`), date range (`range`), compare switch (`cmp`), cross-filter
 * selections (`x`) and the focused widget (`w`). Absent = default, so the plain dashboard URL stays clean.
 */
import { COMPARE_MODES, DATE_PRESETS, filterGroupSchema, emptyGroup, type CompareMode, type DatePreset, type DateRange, type FilterGroup } from "@/lib/api/schemas/analytics"
import { GROUP_PARAM, parseGroup, serializeGroup } from "@/lib/filters/group"
import type { CrossFilter } from "./cross-filter"

/** `none` switches comparison off everywhere, including widgets that compare by default. */
export type CompareSwitch = CompareMode | "none" | null

export interface ViewState {
  filter: FilterGroup
  range: DateRange | null
  compare: CompareSwitch
  cross: CrossFilter[]
  widget: string | null
}

export const emptyView = (): ViewState => ({ filter: emptyGroup(), range: null, compare: null, cross: [], widget: null })

const PARAMS = [GROUP_PARAM, "range", "cmp", "x", "w"] as const
const ISO = /^\d{4}-\d{2}-\d{2}$/
const validDay = (s: string) => ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)

export function rangeToParam(range: DateRange | null): string | null {
  if (!range) return null
  return typeof range === "string" ? range : `${range.from}..${range.to}`
}

export function rangeFromParam(raw: string | null): DateRange | null {
  if (!raw) return null
  if ((DATE_PRESETS as readonly string[]).includes(raw)) return raw as DatePreset
  const [from, to] = raw.split("..")
  return from && to && validDay(from) && validDay(to) && from <= to ? { from, to } : null
}

function parseCross(raw: string | null): CrossFilter[] {
  if (!raw) return []
  try {
    const list: unknown = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list.flatMap((item: Record<string, unknown>) => {
      const filter = filterGroupSchema.safeParse(item?.f)
      return filter.success && typeof item.w === "string" && typeof item.l === "string" ? [{ id: `${item.w}:${item.l}`, widget: item.w, label: item.l, filter: filter.data }] : []
    })
  } catch {
    return []
  }
}

const serializeCross = (list: CrossFilter[]): string | null => (list.length === 0 ? null : JSON.stringify(list.map((c) => ({ w: c.widget, l: c.label, f: c.filter }))))

function parseCompare(raw: string | null): CompareSwitch {
  if (raw === "none") return "none"
  return (COMPARE_MODES as readonly string[]).includes(raw ?? "") ? (raw as CompareMode) : null
}

export function parseViewState(params: URLSearchParams): ViewState {
  return {
    filter: parseGroup(params.get(GROUP_PARAM)),
    range: rangeFromParam(params.get("range")),
    compare: parseCompare(params.get("cmp")),
    cross: parseCross(params.get("x")),
    widget: params.get("w") || null,
  }
}

/** Writes the view state into a copy of `params`, leaving unrelated parameters alone. */
export function applyViewState(params: URLSearchParams, state: ViewState): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const key of PARAMS) next.delete(key)
  const entries: [string, string | null][] = [
    [GROUP_PARAM, serializeGroup(state.filter)],
    ["range", rangeToParam(state.range)],
    ["cmp", state.compare],
    ["x", serializeCross(state.cross)],
    ["w", state.widget],
  ]
  for (const [key, value] of entries) if (value) next.set(key, value)
  return next
}
