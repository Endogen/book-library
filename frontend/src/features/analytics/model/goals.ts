import type { GoalProgress, GoalStatus, Goals, GoalsInput } from "@/lib/api/schemas/analytics"
import { formatValue, type Localization } from "./format"

export const STATUS_LABEL: Record<GoalStatus, string> = {
  done: "Done",
  ahead: "Ahead of pace",
  on_track: "On track",
  behind: "Behind pace",
  missed: "Missed",
  upcoming: "Not started",
}

/** Tone per status; the label always accompanies it. */
export const STATUS_TONE: Record<GoalStatus, "good" | "neutral" | "warn" | "bad"> = {
  done: "good",
  ahead: "good",
  on_track: "good",
  behind: "warn",
  missed: "bad",
  upcoming: "neutral",
}

export type GoalKey = "reading" | "buying_count" | "buying_spend"

export const GOAL_KEYS: GoalKey[] = ["reading", "buying_count", "buying_spend"]

export const clamp01 = (n: number): number => Math.min(1, Math.max(0, n))

/** Ring fill, 0..1. The engine reports pct as 0..100 and it can exceed 100 once the goal is beaten. */
export const ringFraction = (p: GoalProgress): number => clamp01(p.pct / 100)

/** A goal figure: the budget as money in the owner's currency, anything else as a whole number. */
export const goalFigure = (n: number, money: boolean, format?: Localization): string => formatValue(n, money ? "currency" : "integer", format)

/** Where the year is heading, as a sentence ("You are on course to finish 14 by December; 2 ahead of the target"). */
export function projectionText(p: GoalProgress, unit: string): string {
  if (p.status === "done") return `Goal reached with ${p.done} ${unit}.`
  if (p.projected === null) return "Too early in the year to project a finish."
  const projected = Math.round(p.projected)
  const gap = projected - p.target
  if (gap >= 0) return `At this pace you will finish with about ${projected} ${unit}${gap > 0 ? `, ${gap} over the target` : ", right on target"}.`
  return `At this pace you will finish with about ${projected} ${unit}, ${-gap} short of the target.`
}

/** Compares the pace so far with the straight-line expectation: "2 ahead", "3 behind", "level". */
export function paceText(p: GoalProgress): string {
  const diff = Math.round(p.done - p.expected_by_now)
  if (diff === 0) return "Level with a steady pace"
  return diff > 0 ? `${diff} ahead of a steady pace` : `${-diff} behind a steady pace`
}

export interface GoalDraft {
  reading: string
  buying: string
  budget: string
}

export const draftOf = (g: Goals): GoalDraft => ({ reading: g.reading_target?.toString() ?? "", buying: g.buying_target?.toString() ?? "", budget: g.buying_budget?.toString() ?? "" })

const parse = (text: string, integer: boolean): number | null | undefined => {
  const t = text.trim().replace(",", ".")
  if (t === "") return null
  const n = Number(t)
  if (!Number.isFinite(n) || n <= 0) return undefined
  return integer ? (Number.isInteger(n) ? n : undefined) : n
}

/** The PUT body for a draft: blank clears a goal, a positive number sets it, anything else is invalid (undefined). */
export function toGoalsInput(d: GoalDraft): GoalsInput | undefined {
  const reading_target = parse(d.reading, true)
  const buying_target = parse(d.buying, true)
  const buying_budget = parse(d.budget, false)
  if (reading_target === undefined || buying_target === undefined || buying_budget === undefined) return undefined
  return { reading_target, buying_target, buying_budget }
}

export const hasAnyGoal = (g: Goals): boolean => GOAL_KEYS.some((k) => g[k] !== null)
