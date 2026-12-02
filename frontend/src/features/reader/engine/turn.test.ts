import { describe, expect, it } from "vitest"
import { isCommitted, progressFromPointer, settleTarget, shadowStrength, turnReducer, zoneAt, type Geometry, type TurnContext, type TurnEvent, type TurnState } from "./turn"

const spread: Geometry = { spineX: 500, width: 400, edge: 0.25, single: false }
const single: Geometry = { spineX: 0, width: 300, edge: 0.25, single: true }
const ctx = (geometry: Geometry, canTurn = () => true): TurnContext => ({ geometry, canTurn })
const run = (events: TurnEvent[], c: TurnContext, state: TurnState = { phase: "idle" }) => events.reduce((s, e) => turnReducer(s, e, c), state)

describe("zoneAt", () => {
  it("turns on the outer quarter of each page of a spread", () => {
    expect(zoneAt(880, spread)).toBe("right")
    expect(zoneAt(120, spread)).toBe("left")
    expect(zoneAt(600, spread)).toBe("center")
    expect(zoneAt(450, spread)).toBe("center")
  })
  it("uses both edges of the single page", () => {
    expect(zoneAt(10, single)).toBe("left")
    expect(zoneAt(290, single)).toBe("right")
    expect(zoneAt(150, single)).toBe("center")
  })
})

describe("progressFromPointer", () => {
  it("maps the fingertip to the leaf angle", () => {
    expect(progressFromPointer(900, spread)).toBeCloseTo(0)
    expect(progressFromPointer(500, spread)).toBeCloseTo(0.5)
    expect(progressFromPointer(100, spread)).toBeCloseTo(1)
    expect(progressFromPointer(700, spread)).toBeCloseTo(1 / 3, 2)
  })
  it("saturates beyond the page", () => {
    expect(progressFromPointer(2000, spread)).toBe(0)
    expect(progressFromPointer(-200, spread)).toBe(1)
  })
})

describe("settleTarget", () => {
  it("commits past the middle and falls back before it", () => {
    expect(settleTarget(0.7, 0, 1)).toBe(1)
    expect(settleTarget(0.3, 0, 1)).toBe(0)
  })
  it("lets a flick override the position", () => {
    expect(settleTarget(0.2, -900, 1)).toBe(1)
    expect(settleTarget(0.8, 900, 1)).toBe(0)
    expect(settleTarget(0.8, 900, -1)).toBe(0)
  })
  it("knows what a committed turn is", () => {
    expect(isCommitted(1, 1)).toBe(true)
    expect(isCommitted(1, 0)).toBe(false)
    expect(isCommitted(-1, 0)).toBe(true)
  })
})

describe("turnReducer", () => {
  it("turns forward on a tap in the right zone and back in the left", () => {
    const fwd = run([{ type: "press", x: 880, y: 300, zone: "right", touch: false }, { type: "release", x: 880, velocityX: 0 }], ctx(spread))
    expect(fwd).toEqual({ phase: "settle", dir: 1, from: 0, to: 1 })
    const back = run([{ type: "press", x: 120, y: 300, zone: "left", touch: false }, { type: "release", x: 120, velocityX: 0 }], ctx(spread))
    expect(back).toEqual({ phase: "settle", dir: -1, from: 1, to: 0 })
  })

  it("ignores presses in the middle for mouse users, but lets touch swipe from anywhere", () => {
    expect(run([{ type: "press", x: 600, y: 300, zone: "center", touch: false }], ctx(spread))).toEqual({ phase: "idle" })
    const swiping = run(
      [
        { type: "press", x: 600, y: 300, zone: "center", touch: true },
        { type: "move", x: 540, y: 302 },
      ],
      ctx(spread),
    )
    expect(run([{ type: "press", x: 600, y: 300, zone: "center", touch: true }, { type: "release", x: 600, velocityX: 0 }], ctx(spread))).toEqual({ phase: "idle" })
    expect(swiping.phase).toBe("drag")
    expect(swiping).toMatchObject({ dir: 1 })
  })

  it("follows the pointer while dragging and commits on a far release", () => {
    const state = run(
      [
        { type: "press", x: 880, y: 300, zone: "right", touch: false },
        { type: "move", x: 860, y: 300 },
        { type: "move", x: 300, y: 300 },
        { type: "release", x: 300, velocityX: -50 },
      ],
      ctx(spread),
    )
    expect(state).toMatchObject({ phase: "settle", dir: 1, to: 1 })
    expect((state as { from: number }).from).toBeGreaterThan(0.5)
  })

  it("springs back when released before the middle", () => {
    const state = run(
      [
        { type: "press", x: 880, y: 300, zone: "right", touch: false },
        { type: "move", x: 860, y: 300 },
        { type: "move", x: 760, y: 300 },
        { type: "release", x: 760, velocityX: 0 },
      ],
      ctx(spread),
    )
    expect(state).toMatchObject({ phase: "settle", dir: 1, to: 0 })
  })

  it("does not start a turn past the first or last page, nor on vertical drags", () => {
    const blocked = ctx(spread, () => false)
    expect(run([{ type: "press", x: 880, y: 300, zone: "right", touch: false }], blocked)).toEqual({ phase: "idle" })
    const vertical = run([{ type: "press", x: 600, y: 300, zone: "center", touch: true }, { type: "move", x: 596, y: 380 }], ctx(spread))
    expect(vertical.phase).toBe("armed")
  })

  it("accepts programmatic turns only when idle and allowed", () => {
    expect(turnReducer({ phase: "idle" }, { type: "programmatic", dir: 1 }, ctx(spread))).toMatchObject({ phase: "settle", dir: 1, to: 1 })
    expect(turnReducer({ phase: "idle" }, { type: "programmatic", dir: -1 }, ctx(spread, () => false))).toEqual({ phase: "idle" })
    const busy: TurnState = { phase: "settle", dir: 1, from: 0, to: 1 }
    expect(turnReducer(busy, { type: "programmatic", dir: 1 }, ctx(spread))).toBe(busy)
  })

  it("returns to idle when settled and releases a cancelled drag back to its start", () => {
    expect(turnReducer({ phase: "settle", dir: 1, from: 0, to: 1 }, { type: "settled" }, ctx(spread))).toEqual({ phase: "idle" })
    expect(turnReducer({ phase: "drag", dir: 1, progress: 0.4, lastX: 0 }, { type: "cancel" }, ctx(spread))).toEqual({ phase: "settle", dir: 1, from: 0.4, to: 0 })
  })
})

describe("shadowStrength", () => {
  it("peaks mid-turn", () => {
    expect(shadowStrength(0)).toBeCloseTo(0)
    expect(shadowStrength(0.5)).toBeCloseTo(1)
    expect(shadowStrength(1)).toBeCloseTo(0)
  })
})
