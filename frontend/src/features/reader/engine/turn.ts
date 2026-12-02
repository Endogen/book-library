/**
 * Gesture state machine and maths for the page turn.
 *
 * The turning leaf is hinged at the spine. Its angle runs from 0 (flat on the right) to PI (flat on the left),
 * expressed as `progress` 0..1. A fingertip on the leaf's free edge sits at x = spineX + W cos(angle), so the
 * pointer position maps straight to progress with an arccosine: the page follows the finger like paper does.
 */
export type TurnDir = 1 | -1
export type Zone = "left" | "right" | "center"

export interface Geometry {
  /** x of the hinge (the spine, or the left edge of the page in single mode). */
  spineX: number
  /** Width of one page. */
  width: number
  /** Share of a page's outer edge that acts as a turn zone (0..0.5). */
  edge: number
  /** Single-page mode: only the right-hand side exists. */
  single: boolean
}

export type TurnState =
  | { phase: "idle" }
  | { phase: "armed"; dir: TurnDir; startX: number; startY: number; fromEdge: boolean }
  | { phase: "drag"; dir: TurnDir; progress: number; lastX: number }
  | { phase: "settle"; dir: TurnDir; from: number; to: 0 | 1 }

export type TurnEvent =
  | { type: "press"; x: number; y: number; zone: Zone | null; touch: boolean }
  | { type: "move"; x: number; y: number }
  | { type: "release"; x: number; velocityX: number }
  | { type: "cancel" }
  | { type: "settled" }
  | { type: "programmatic"; dir: TurnDir }

const DRAG_SLOP = 8

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** Which part of the page area a pointer is on. Outer edges turn pages, the middle toggles the chrome. */
export function zoneAt(x: number, geometry: Geometry): Zone {
  const { spineX, width, edge, single } = geometry
  const rel = (x - spineX) / width
  if (single) {
    if (rel < edge) return "left"
    return rel > 1 - edge ? "right" : "center"
  }
  if (rel >= 1 - edge && rel <= 1.2) return "right"
  if (rel <= -(1 - edge) && rel >= -1.2) return "left"
  return "center"
}

/** Leaf progress for a pointer x: the arccosine mapping described above. */
export function progressFromPointer(x: number, geometry: Geometry): number {
  const c = Math.min(1, Math.max(-1, (x - geometry.spineX) / geometry.width))
  return Math.acos(c) / Math.PI
}

/** 1 when the leaf should end on the left (turned), 0 when it falls back to the right. */
export function settleTarget(progress: number, velocityX: number, dir: TurnDir): 0 | 1 {
  const FLICK = 520
  if (dir === 1) {
    if (velocityX <= -FLICK) return 1
    if (velocityX >= FLICK) return 0
  } else {
    if (velocityX >= FLICK) return 0
    if (velocityX <= -FLICK) return 1
  }
  return progress >= 0.5 ? 1 : 0
}

/** Did the settle target complete the turn in the direction it was started? */
export const isCommitted = (dir: TurnDir, to: 0 | 1) => (dir === 1 ? to === 1 : to === 0)

/** Which direction a press in `zone` would turn (single mode only has "right" = forward, "left" = back). */
export const dirOfZone = (zone: Zone): TurnDir | null => (zone === "right" ? 1 : zone === "left" ? -1 : null)

export interface TurnContext {
  geometry: Geometry
  canTurn: (dir: TurnDir) => boolean
}

const startProgress = (dir: TurnDir) => (dir === 1 ? 0 : 1)

function onPress(event: Extract<TurnEvent, { type: "press" }>, ctx: TurnContext): TurnState {
  const dir = event.zone ? dirOfZone(event.zone) : null
  // Touch swipes may start anywhere: the direction is decided by the first movement.
  if (dir === null && !event.touch) return { phase: "idle" }
  if (dir !== null && !ctx.canTurn(dir)) return { phase: "idle" }
  return { phase: "armed", dir: dir ?? 1, startX: event.x, startY: event.y, fromEdge: dir !== null }
}

function onMove(state: TurnState, event: Extract<TurnEvent, { type: "move" }>, ctx: TurnContext): TurnState {
  if (state.phase === "armed") {
    const dx = event.x - state.startX
    const dy = event.y - state.startY
    if (Math.abs(dx) < DRAG_SLOP || Math.abs(dy) > Math.abs(dx)) return state
    const dir: TurnDir = dx < 0 ? 1 : -1
    if (!ctx.canTurn(dir)) return { phase: "idle" }
    return { phase: "drag", dir, progress: startProgress(dir), lastX: event.x }
  }
  if (state.phase === "drag") {
    const wanted = progressFromPointer(event.x, ctx.geometry)
    // The leaf can only travel the way it was grabbed: a forward leaf starts at 0, a backward one at 1.
    return { ...state, progress: wanted, lastX: event.x }
  }
  return state
}

function onRelease(state: TurnState, event: Extract<TurnEvent, { type: "release" }>): TurnState {
  if (state.phase === "armed") {
    // A tap on an edge zone turns the page; taps elsewhere are handled by the caller (state returns to idle).
    if (!state.fromEdge) return { phase: "idle" }
    return { phase: "settle", dir: state.dir, from: startProgress(state.dir), to: startProgress(state.dir) === 0 ? 1 : 0 }
  }
  if (state.phase === "drag") {
    return { phase: "settle", dir: state.dir, from: state.progress, to: settleTarget(state.progress, event.velocityX, state.dir) }
  }
  return state
}

function onProgrammatic(state: TurnState, dir: TurnDir, ctx: TurnContext): TurnState {
  if (state.phase !== "idle" || !ctx.canTurn(dir)) return state
  return { phase: "settle", dir, from: startProgress(dir), to: dir === 1 ? 1 : 0 }
}

function onCancel(state: TurnState): TurnState {
  return state.phase === "drag" ? { phase: "settle", dir: state.dir, from: state.progress, to: startProgress(state.dir) } : { phase: "idle" }
}

export function turnReducer(state: TurnState, event: TurnEvent, ctx: TurnContext): TurnState {
  switch (event.type) {
    case "press":
      return state.phase === "settle" ? state : onPress(event, ctx)
    case "move":
      return onMove(state, event, ctx)
    case "release":
      return onRelease(state, event)
    case "programmatic":
      return onProgrammatic(state, event.dir, ctx)
    case "cancel":
      return onCancel(state)
    case "settled":
      return { phase: "idle" }
  }
}

/** Shading helpers: the shadow under a turning leaf peaks mid-turn. */
export const shadowStrength = (progress: number) => Math.sin(clamp01(progress) * Math.PI)
