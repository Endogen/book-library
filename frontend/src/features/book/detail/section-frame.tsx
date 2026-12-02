"use client"

import { ChevronDown } from "lucide-react"
import { motion, useReducedMotion } from "motion/react"
import { useId, useState, type ReactNode } from "react"
import { useMediaQuery } from "@/hooks/use-media-query"
import { cn } from "@/lib/utils"

interface SectionFrameProps {
  id: string
  title: string
  eyebrow?: string
  actions?: ReactNode
  /** On phones every section collapses; the first ones start open. */
  openOnPhones?: boolean
  children: ReactNode
  className?: string
}

/** One chapter of the detail page: anchored, revealed on scroll, collapsible on phones. */
export function SectionFrame({ id, title, eyebrow, actions, openOnPhones = false, children, className }: SectionFrameProps) {
  const roomy = useMediaQuery("(min-width: 768px)", true)
  const reduced = useReducedMotion()
  const [toggled, setToggled] = useState<boolean | null>(null)
  const panel = useId()
  const open = roomy || (toggled ?? openOnPhones)
  return (
    <motion.section
      id={id}
      aria-labelledby={`${id}-title`}
      data-section={id}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -8% 0px" }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className={cn("scroll-mt-32 print:break-inside-avoid", className)}
    >
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-border pb-3">
        <div className="min-w-0 flex-1">
          {eyebrow && <p className="eyebrow mb-1.5">{eyebrow}</p>}
          <h2 id={`${id}-title`} className="font-display text-title leading-tight font-medium">
            {roomy ? (
              title
            ) : (
              <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setToggled(!open)} className="-my-2 flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
                {title}
                <ChevronDown aria-hidden="true" className={cn("size-5 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} />
              </button>
            )}
          </h2>
        </div>
        {actions && open && <div className="flex shrink-0 items-center gap-2 print:hidden">{actions}</div>}
      </header>
      <div id={panel} hidden={!open} className="pt-5 print:block!">
        {children}
      </div>
    </motion.section>
  )
}

/** Label/value rows of a ledger: hairline between rows, values right-aligned on wide screens. */
export function Ledger({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("divide-y divide-border border-y border-border", className)}>{children}</dl>
}

export function LedgerRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(6rem,9rem)_1fr] items-baseline gap-x-4 gap-y-1 py-2.5 text-sm">
      <dt className="eyebrow">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}
