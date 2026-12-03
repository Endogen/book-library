import { expect, type Locator, type Page } from "@playwright/test"

/**
 * Condition-based replacements for fixed sleeps. Specs wait for a state the page can be observed in, never for a
 * guessed number of milliseconds (`page.waitForTimeout` is banned in `e2e/**` by ESLint).
 */

/** Frames of continuous quiet that count as "settled": long enough to see a transition restart on the next style flush. */
const QUIET_FRAMES = 3

/**
 * Resolves once nothing has been animating for a few consecutive frames: no running CSS transition, CSS animation or
 * Web Animation with a finite length (endless ones, like a spinner or a shimmer, never end and are ignored).
 * Because it needs those quiet frames, it also guarantees the browser has laid the page out again after a resize,
 * a class change or a scroll.
 *
 * It sees what the browser's animation engine sees. Motion springs (`animate(motionValue, ...)`) are driven from
 * JavaScript and are invisible here: wait for their outcome instead (a label that changes, a box that comes to rest).
 */
export async function animationsIdle(page: Page): Promise<void> {
  await page.waitForFunction(
    (quiet) =>
      new Promise<boolean>((resolve) => {
        const busy = () =>
          document.getAnimations().some((a) => {
            const iterations = a.effect?.getComputedTiming().iterations
            return a.playState === "running" && iterations !== Infinity
          })
        let still = 0
        const frame = () => {
          still = busy() ? 0 : still + 1
          if (still >= quiet) resolve(true)
          else if (still === 0) resolve(false) // busy: let waitForFunction ask again
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),
    QUIET_FRAMES,
  )
}

/** Resolves after `n` animation frames: lets a scroll, resize or pointer event flow through React and the browser's layout. */
export function nextFrames(page: Page, n = 2): Promise<void> {
  return page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        const step = (left: number) => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1)))
        step(count)
      }),
    n,
  )
}

/**
 * Waits until the element is fully opaque (its own opacity times every ancestor's), which is when a fade-in entrance is
 * over. Entrances that start after a delay (`delay: 0.12`) sit still at first, so a box that "has not moved for a few
 * frames" is not yet at rest: opacity reaches exactly 1 only when the entrance has finished. Motion springs are invisible
 * to `animationsIdle`, so this is the signal for them.
 */
export async function fullyOpaque(locator: Locator): Promise<void> {
  await expect
    .poll(() =>
      locator.evaluate((el) => {
        let opacity = 1
        for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity)
        return opacity
      }),
    )
    .toBe(1)
}

export interface RestingBox {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Waits until the element's box has not moved or resized for a few frames (an entrance animation, a pop from the
 * previous click) and returns it. Measured every frame in the page, so there is no polling interval to tune.
 */
export async function restingBox(locator: Locator, tolerance = 0.05): Promise<RestingBox> {
  const box = await locator.evaluate(
    (el, { quiet, tol }) =>
      new Promise<RestingBox | null>((resolve) => {
        const read = (): RestingBox | null => {
          const r = el.getBoundingClientRect()
          return r.width === 0 && r.height === 0 ? null : { x: r.x, y: r.y, width: r.width, height: r.height }
        }
        const same = (a: RestingBox, b: RestingBox) => ["x", "y", "width", "height"].every((k) => Math.abs(a[k as keyof RestingBox] - b[k as keyof RestingBox]) < tol)
        let last = read()
        let still = 0
        const frame = () => {
          const now = read()
          still = last && now && same(last, now) ? still + 1 : 0
          last = now
          if (still >= quiet) resolve(now)
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),
    { quiet: QUIET_FRAMES, tol: tolerance },
  )
  if (!box) throw new Error("the element has no box (it is hidden or detached)")
  return box
}
