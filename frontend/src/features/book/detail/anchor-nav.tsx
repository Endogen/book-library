"use client"

import { useReducedMotion } from "motion/react"
import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"
import { SECTION_LABEL, type SectionId } from "../lib/sections"

/** The section nearest the top third of the viewport. */
function useActiveSection(ids: readonly SectionId[]): SectionId | null {
  const [active, setActive] = useState<SectionId | null>(null)
  const key = ids.join(",")
  useEffect(() => {
    const els = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => el !== null)
    if (els.length === 0 || typeof IntersectionObserver === "undefined") return
    const visible = new Set<string>()
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target.id)
          else visible.delete(e.target.id)
        }
        const first = ids.find((id) => visible.has(id))
        if (first) setActive(first)
      },
      { rootMargin: "-25% 0px -60% 0px" },
    )
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
    // `key` stands for `ids`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return active
}

/** "On this page": a sticky table of contents for the sections the page actually has. Desktop only. */
export function AnchorNav({ ids }: { ids: readonly SectionId[] }) {
  const active = useActiveSection(ids)
  const reduced = useReducedMotion()
  const go = (id: SectionId) => {
    const el = document.getElementById(id)
    if (!el) return
    el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" })
    el.setAttribute("tabindex", "-1")
    el.focus({ preventScroll: true })
  }
  return (
    <nav aria-label="On this page" className="sticky top-32 hidden lg:block print:hidden">
      <p className="eyebrow mb-3">On this page</p>
      <ol className="space-y-px border-l border-border">
        {ids.map((id) => (
          <li key={id}>
            <a
              href={`#${id}`}
              onClick={(e) => {
                e.preventDefault()
                go(id)
              }}
              aria-current={active === id ? "location" : undefined}
              className={cn(
                "-ml-px block min-h-9 border-l-2 border-transparent py-1.5 pr-2 pl-4 text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/70",
                active === id && "border-brass font-medium text-foreground",
              )}
            >
              {SECTION_LABEL[id]}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}
