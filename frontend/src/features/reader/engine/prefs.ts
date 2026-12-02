/** Reader preferences: a plain reducer, validation of stored values, and the three reading themes. */

export const THEME_IDS = ["paper", "sepia", "night"] as const
export type ReaderTheme = (typeof THEME_IDS)[number]
export const FAMILY_IDS = ["serif", "sans", "easy"] as const
export type ReaderFamily = (typeof FAMILY_IDS)[number]

export interface ReaderPrefs {
  /** Body size in px. */
  fontSize: number
  family: ReaderFamily
  lineHeight: number
  theme: ReaderTheme
}

export const FONT_SIZE = { min: 13, max: 30, step: 1 } as const
export const LINE_HEIGHT = { min: 1.3, max: 2.1, step: 0.1 } as const

export const DEFAULT_PREFS: ReaderPrefs = { fontSize: 18, family: "serif", lineHeight: 1.6, theme: "paper" }

export type PrefsAction =
  | { type: "fontSize"; delta: number }
  | { type: "setFontSize"; value: number }
  | { type: "lineHeight"; delta: number }
  | { type: "family"; value: ReaderFamily }
  | { type: "theme"; value: ReaderTheme }
  | { type: "reset" }

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const round1 = (v: number) => Math.round(v * 10) / 10

export function prefsReducer(state: ReaderPrefs, action: PrefsAction): ReaderPrefs {
  switch (action.type) {
    case "fontSize":
      return { ...state, fontSize: clamp(state.fontSize + action.delta * FONT_SIZE.step, FONT_SIZE.min, FONT_SIZE.max) }
    case "setFontSize":
      return { ...state, fontSize: clamp(Math.round(action.value), FONT_SIZE.min, FONT_SIZE.max) }
    case "lineHeight":
      return { ...state, lineHeight: round1(clamp(state.lineHeight + action.delta * LINE_HEIGHT.step, LINE_HEIGHT.min, LINE_HEIGHT.max)) }
    case "family":
      return { ...state, family: action.value }
    case "theme":
      return { ...state, theme: action.value }
    case "reset":
      return { ...DEFAULT_PREFS, theme: state.theme }
  }
}

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v)

/** Anything read from storage is untrusted: keep valid fields, default the rest. */
export function parsePrefs(raw: unknown, fallback: ReaderPrefs = DEFAULT_PREFS): ReaderPrefs {
  if (typeof raw !== "object" || raw === null) return fallback
  const r = raw as Record<string, unknown>
  const num = (v: unknown, min: number, max: number, dflt: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, min, max) : dflt)
  return {
    fontSize: num(r.fontSize, FONT_SIZE.min, FONT_SIZE.max, fallback.fontSize),
    lineHeight: num(r.lineHeight, LINE_HEIGHT.min, LINE_HEIGHT.max, fallback.lineHeight),
    family: isOneOf(FAMILY_IDS, r.family) ? r.family : fallback.family,
    theme: isOneOf(THEME_IDS, r.theme) ? r.theme : fallback.theme,
  }
}

export interface ThemeColors {
  label: string
  /** Page paper. */
  page: string
  /** Body text. */
  ink: string
  /** Secondary text (page numbers, captions). */
  muted: string
  /** Hairlines and the page-edge stack. */
  rule: string
  /** Links and marks. */
  accent: string
  /** The desk behind the book. */
  desk: string
  /** Search highlight background. */
  mark: string
}

export const THEMES: Record<ReaderTheme, ThemeColors> = {
  paper: { label: "Paper", page: "#fbf6e9", ink: "#1f1a14", muted: "#5d5142", rule: "#d6c9a8", accent: "#6e1f2a", desk: "#e4d9bf", mark: "#f1d98a" },
  sepia: { label: "Sepia", page: "#f1e2c2", ink: "#3b2a18", muted: "#69563c", rule: "#cdb88f", accent: "#7a2a14", desk: "#d8c39a", mark: "#e6c36a" },
  night: { label: "Night", page: "#1c1812", ink: "#e1d5ba", muted: "#a89a7f", rule: "#3d3428", accent: "#e0b45f", desk: "#0f0d0a", mark: "#6b5420" },
}

function channel(v: number): number {
  const c = v / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const n = parseInt(hex.replace("#", ""), 16)
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}

/** WCAG contrast ratio between two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

export const FAMILY_LABEL: Record<ReaderFamily, string> = { serif: "Serif", sans: "Sans", easy: "Easy read" }
