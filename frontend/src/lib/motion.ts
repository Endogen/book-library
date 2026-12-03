/**
 * Motion presets. Springs for physical things (cards, sheets), short eased tweens
 * for opacity/colour. Every preset has a reduced-motion twin via `useMotionPreset`.
 * Durations stay within 150-400 ms (ARCHITECTURE section 8).
 */
import type { Transition, Variants } from "motion/react"
import { MotionConfigContext, useReducedMotion } from "motion/react"
import { useContext } from "react"

export const ease = {
  /** Gentle, paper-like deceleration. Mirrors --ease-paper in globals.css. */
  paper: [0.22, 1, 0.36, 1] as const,
  standard: [0.4, 0, 0.2, 1] as const,
}

export const duration = { fast: 0.15, base: 0.25, slow: 0.4 } as const

export const spring = {
  /** Snappy UI response: buttons, chips, toggles. */
  snappy: { type: "spring", stiffness: 520, damping: 38, mass: 0.8 },
  /** Default movement: sheets, cards lifting. */
  smooth: { type: "spring", stiffness: 320, damping: 32, mass: 0.9 },
  /** Heavier object: a book being pulled off the shelf. */
  book: { type: "spring", stiffness: 210, damping: 24, mass: 1.1 },
} as const satisfies Record<string, Transition>

export const tween = {
  fade: { duration: duration.base, ease: ease.paper },
  quick: { duration: duration.fast, ease: ease.standard },
} as const satisfies Record<string, Transition>

export const variants = {
  fade: {
    hidden: { opacity: 0 },
    show: { opacity: 1, transition: tween.fade },
    exit: { opacity: 0, transition: tween.quick },
  },
} as const satisfies Record<string, Variants>

/** Replaces movement with a plain fade. */
const reduced: Variants = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { duration: 0.01 } }, exit: { opacity: 0 } }

export type VariantName = keyof typeof variants

/** Returns the variants for `name`, or an opacity-only twin when the user prefers reduced motion. */
export function useMotionPreset(name: VariantName): Variants {
  const reduce = useReducedMotion()
  return reduce ? reduced : variants[name]
}

/**
 * Whether decorative motion may play: false for `prefers-reduced-motion` and for the Settings > Appearance override
 * ("reduce"), true for the "full" override. (`useReducedMotion` alone only knows the system setting.)
 */
export function useMotionAllowed(): boolean {
  const { reducedMotion } = useContext(MotionConfigContext)
  const system = useReducedMotion()
  if (reducedMotion === "always") return false
  if (reducedMotion === "never") return true
  return !system
}
