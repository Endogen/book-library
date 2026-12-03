import { DEFAULT_COLUMNS, columnByKey, normaliseColumns } from "@/lib/book-columns"
import { specFor } from "./columns"

export const LIST_DENSITIES = ["compact", "comfortable", "spacious"] as const
export type ListDensity = (typeof LIST_DENSITIES)[number]

/** Everything the user can configure about the table. Order of `columns` is display order. */
export interface ColumnConfig {
  columns: string[]
  /** Overrides of the catalogue width, per column key. */
  widths: Record<string, number>
  density: ListDensity
}

export const MAX_WIDTH = 640

export const DEFAULT_CONFIG: ColumnConfig = { columns: [...DEFAULT_COLUMNS], widths: {}, density: "comfortable" }

export type ColumnAction =
  | { type: "toggle"; key: string }
  | { type: "move"; key: string; to: number }
  | { type: "nudge"; key: string; dir: -1 | 1 }
  | { type: "resize"; key: string; width: number }
  | { type: "density"; density: ListDensity }
  | { type: "set"; keys: readonly string[] }
  | { type: "reset" }

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

function toggle(config: ColumnConfig, key: string): ColumnConfig {
  if (!columnByKey(key)) return config
  if (!config.columns.includes(key)) return { ...config, columns: [...config.columns, key] }
  // A table with no columns is not a table.
  if (config.columns.length === 1) return config
  return { ...config, columns: config.columns.filter((k) => k !== key) }
}

function move(config: ColumnConfig, key: string, to: number): ColumnConfig {
  const from = config.columns.indexOf(key)
  if (from < 0) return config
  const target = clamp(to, 0, config.columns.length - 1)
  if (target === from) return config
  const columns = config.columns.filter((k) => k !== key)
  columns.splice(target, 0, key)
  return { ...config, columns }
}

/** A width within the column's limits. */
export function clampWidth(key: string, width: number): number {
  return Math.round(clamp(width, specFor(key).min, MAX_WIDTH))
}

function resize(config: ColumnConfig, key: string, width: number): ColumnConfig {
  if (specFor(key).fixed || !config.columns.includes(key)) return config
  const next = clampWidth(key, width)
  // Back at the default width means "no preference": the column is free to give way to fit the table again.
  if (next === specFor(key).width) return { ...config, widths: Object.fromEntries(Object.entries(config.widths).filter(([k]) => k !== key)) }
  return { ...config, widths: { ...config.widths, [key]: next } }
}

export function reduceConfig(config: ColumnConfig, action: ColumnAction): ColumnConfig {
  switch (action.type) {
    case "toggle":
      return toggle(config, action.key)
    case "move":
      return move(config, action.key, action.to)
    case "nudge":
      return move(config, action.key, config.columns.indexOf(action.key) + action.dir)
    case "resize":
      return resize(config, action.key, action.width)
    case "density":
      return { ...config, density: action.density }
    case "set":
      return { ...config, columns: normaliseColumns(action.keys) }
    case "reset":
      return { ...DEFAULT_CONFIG, columns: [...DEFAULT_CONFIG.columns] }
  }
}

export function columnWidth(config: ColumnConfig, key: string): number {
  return config.widths[key] ?? specFor(key).width
}

export function totalWidth(config: ColumnConfig): number {
  return config.columns.reduce((sum, key) => sum + columnWidth(config, key), 0)
}

/* -------------------------------------------------------------- persistence */

export const STORAGE_KEY = "codex.list.config"

export function serialise(config: ColumnConfig): string {
  return JSON.stringify(config)
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

function cleanWidths(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) return {}
  const out: Record<string, number> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (columnByKey(key) && typeof value === "number" && Number.isFinite(value)) out[key] = Math.round(clamp(value, specFor(key).min, MAX_WIDTH))
  }
  return out
}

/** Reads what `serialise` wrote. Anything unusable yields null so the caller falls back to defaults. */
export function parseStored(raw: string | null): ColumnConfig | null {
  if (!raw) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(data) || !Array.isArray(data.columns)) return null
  const columns = normaliseColumns(data.columns.filter((k): k is string => typeof k === "string"))
  const density = LIST_DENSITIES.find((d) => d === data.density) ?? DEFAULT_CONFIG.density
  return { columns, widths: cleanWidths(data.widths), density }
}

interface ResolveInput {
  authenticated: boolean
  /** Column list stored on this device, if any. */
  local: readonly string[] | null
  /** `settings.ui.columns` from the server (empty = never set). */
  server: readonly string[] | undefined
}

const usable = (keys: readonly string[] | null | undefined): string[] | null => {
  if (!keys) return null
  const clean = keys.filter((k) => columnByKey(k))
  return clean.length > 0 ? normaliseColumns(clean) : null
}

/**
 * Which column list to show. Signed in, the server's list wins (it follows the owner across devices);
 * anonymous visitors cannot write settings, so their own device's choice wins over the shared default.
 */
export function resolveColumns({ authenticated, local, server }: ResolveInput): string[] {
  const [first, second] = authenticated ? [usable(server), usable(local)] : [usable(local), usable(server)]
  return first ?? second ?? [...DEFAULT_COLUMNS]
}
