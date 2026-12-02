"use client"

import { ArrowLeft, Check } from "lucide-react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { useEffect, useRef, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { ease } from "@/lib/motion"
import { cn } from "@/lib/utils"

interface ProgressProps {
  steps: readonly string[]
  index: number
}

/** Angular progress ribbon: finished steps filled forest, the current one brass. */
export function WizardProgress({ steps, index }: ProgressProps) {
  return (
    <ol aria-label="Progress" className="flex gap-1.5">
      {steps.map((label, i) => {
        const done = i < index
        const current = i === index
        return (
          <li key={label} aria-current={current ? "step" : undefined} className="min-w-0 flex-1">
            <span className={cn("block h-1 transition-colors duration-300", done ? "bg-forest" : current ? "bg-brass" : "bg-border")} />
            <span className={cn("small-caps mt-1.5 flex items-center gap-1 truncate text-[0.6875rem] tracking-wider", current ? "text-foreground" : "text-muted-foreground")}>
              {done && <Check className="size-3 text-forest dark:text-success" aria-hidden="true" />}
              {label}
              <span className="sr-only">{done ? " (done)" : current ? " (current step)" : ""}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

interface WizardShellProps {
  title: string
  /** Heading of the step on screen; focused on every step change. */
  stepTitle: string
  stepKey: string
  progress: ProgressProps
  onBack?: (() => void) | null
  backLabel?: string
  /** +1 forward, -1 backward: picks the slide direction. */
  direction: 1 | -1
  children: ReactNode
  /** Always mounted (the flow hides it itself): keeps the camera warm across steps. */
  persistent?: ReactNode
  wide?: boolean
}

/**
 * Frame shared by the barcode and photo wizards: back button, progress, animated step container and
 * focus management (the step heading takes focus so screen readers announce where they are).
 */
export function WizardShell({ title, stepTitle, stepKey, progress, onBack, backLabel = "Back", direction, children, persistent, wide }: WizardShellProps) {
  const reduce = useReducedMotion()
  const heading = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    heading.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" })
  }, [stepKey, reduce])

  return (
    <div className={cn("mx-auto w-full", wide ? "max-w-6xl" : "max-w-3xl")}>
      <div className="mb-6 space-y-4">
        <div className="flex items-center gap-3">
          {onBack ? (
            <Button type="button" variant="ghost" size="sm" onClick={onBack} className="-ml-2.5">
              <ArrowLeft aria-hidden="true" /> {backLabel}
            </Button>
          ) : (
            <span className="eyebrow">{title}</span>
          )}
        </div>
        <WizardProgress {...progress} />
      </div>
      <h1 ref={heading} tabIndex={-1} className="mb-5 font-display text-headline font-medium outline-none">
        {stepTitle}
      </h1>
      {persistent}
      {/* The slide must never widen the page while it runs: clip sideways only, with room left for focus rings. */}
      <div className="-mx-2 overflow-x-clip px-2">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={stepKey}
            custom={direction}
            initial={reduce ? { opacity: 0 } : { opacity: 0, x: 28 * direction }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: -28 * direction }}
            transition={{ duration: 0.26, ease: ease.paper }}
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}
