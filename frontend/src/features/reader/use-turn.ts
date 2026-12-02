"use client"

import { animate, useMotionValue, type AnimationPlaybackControls, type MotionValue } from "motion/react"
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react"
import { isCommitted, turnReducer, zoneAt, type Geometry, type TurnDir, type TurnEvent, type TurnState } from "./engine/turn"

interface Options {
  canTurn: (dir: TurnDir) => boolean
  /** The leaf landed (or a reduced-motion turn happened): move the book to the neighbouring spread. */
  onCommit: (dir: TurnDir) => void
  /** Called when a press that never became a drag ends in the middle of the page (toggles the chrome). */
  onCenterTap: () => void
  /** Hinge position and page size in client coordinates, read when a gesture starts. */
  getGeometry: () => Geometry | null
  reduced: boolean
  /** Gestures and key turns are ignored while the intro plays. */
  disabled: boolean
}

interface Press {
  x: number
  y: number
  t: number
  center: boolean
  samples: { x: number; t: number }[]
}

const SPRING = { type: "spring", stiffness: 118, damping: 19, mass: 1, restDelta: 0.002, restSpeed: 0.02 } as const
const TAP_MS = 380
const TAP_SLOP = 9

function velocityOf(samples: { x: number; t: number }[]): number {
  if (samples.length < 2) return 0
  const a = samples[0]
  const b = samples[samples.length - 1]
  return b.t > a.t ? ((b.x - a.x) / (b.t - a.t)) * 1000 : 0
}

export interface TurnController {
  state: TurnState
  /** Leaf angle, 0 (flat right) to 1 (flat left). Written every frame without re-rendering. */
  progress: MotionValue<number>
  turn: (dir: TurnDir) => void
  bind: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void
    onPointerMove: (e: PointerEvent<HTMLElement>) => void
    onPointerUp: (e: PointerEvent<HTMLElement>) => void
    onPointerCancel: (e: PointerEvent<HTMLElement>) => void
  }
}

/** Turns pointer events and key presses into leaf progress. The decisions live in engine/turn.ts. */
export function useTurn(options: Options): TurnController {
  const progress = useMotionValue(0)
  const [state, setState] = useState<TurnState>({ phase: "idle" })
  const stateRef = useRef<TurnState>({ phase: "idle" })
  const pressRef = useRef<Press | null>(null)
  const controlsRef = useRef<AnimationPlaybackControls | null>(null)
  const optionsRef = useRef(options)
  useEffect(() => {
    optionsRef.current = options
  })
  useEffect(() => () => controlsRef.current?.stop(), [])

  const send = useCallback(
    (event: TurnEvent, geometry?: Geometry | null): TurnState => {
      const o = optionsRef.current
      const g = geometry ?? o.getGeometry()
      if (!g) return stateRef.current
      const next = turnReducer(stateRef.current, event, { geometry: g, canTurn: o.canTurn })
      stateRef.current = next
      setState(next)
      return next
    },
    [],
  )

  const settle = useCallback(
    (s: Extract<TurnState, { phase: "settle" }>) => {
      const finish = () => {
        stateRef.current = { phase: "idle" }
        setState(stateRef.current)
        if (isCommitted(s.dir, s.to)) optionsRef.current.onCommit(s.dir)
      }
      if (optionsRef.current.reduced) return finish()
      progress.set(s.from)
      controlsRef.current = animate(progress, s.to, { ...SPRING, onComplete: finish })
    },
    [progress],
  )

  const turn = useCallback(
    (dir: TurnDir) => {
      const o = optionsRef.current
      if (o.disabled || stateRef.current.phase !== "idle") return
      const next = send({ type: "programmatic", dir }, o.getGeometry() ?? { spineX: 0, width: 1, edge: 0.25, single: false })
      if (next.phase === "settle") settle(next)
    },
    [send, settle],
  )

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const o = optionsRef.current
      const g = o.getGeometry()
      if (o.disabled || !g || (e.pointerType === "mouse" && e.button !== 0)) return
      const touch = e.pointerType !== "mouse"
      const zone = zoneAt(e.clientX, g)
      pressRef.current = { x: e.clientX, y: e.clientY, t: performance.now(), center: zone === "center", samples: [{ x: e.clientX, t: performance.now() }] }
      send({ type: "press", x: e.clientX, y: e.clientY, zone, touch }, g)
    },
    [send],
  )

  const onPointerMove = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const press = pressRef.current
      if (!press || optionsRef.current.reduced) return
      press.samples = [...press.samples.slice(-3), { x: e.clientX, t: performance.now() }]
      const was = stateRef.current.phase
      const next = send({ type: "move", x: e.clientX, y: e.clientY })
      if (next.phase === "drag") {
        if (was !== "drag") e.currentTarget.setPointerCapture(e.pointerId)
        progress.set(next.progress)
      }
    },
    [progress, send],
  )

  const onPointerUp = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const press = pressRef.current
      pressRef.current = null
      if (!press) return
      const wasIdle = stateRef.current.phase === "armed" || stateRef.current.phase === "idle"
      const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y)
      const next = send({ type: "release", x: e.clientX, velocityX: velocityOf(press.samples) })
      if (next.phase === "settle") settle(next)
      else if (wasIdle && press.center && moved < TAP_SLOP && performance.now() - press.t < TAP_MS) optionsRef.current.onCenterTap()
    },
    [send, settle],
  )

  const onPointerCancel = useCallback(() => {
    pressRef.current = null
    const next = send({ type: "cancel" })
    if (next.phase === "settle") settle(next)
  }, [send, settle])

  return { state, progress, turn, bind: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel } }
}
