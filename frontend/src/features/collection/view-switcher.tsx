"use client"

import { LayoutGrid, Rows3, StretchHorizontal, type LucideIcon } from "lucide-react"
import { motion } from "motion/react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback } from "react"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useHydrated } from "@/hooks/use-hydrated"
import { spring } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { VIEW_KEYS } from "./view-shortcuts"
import { VIEWS, VIEW_LABELS, readStoredView, resolveView, storeView, withView, type ViewMode } from "./view"

const ICONS: Record<ViewMode, LucideIcon> = { list: Rows3, shelf: StretchHorizontal, library: LayoutGrid }

/**
 * Current collection view + setter. URL `?view=` wins, then the remembered view
 * (localStorage), then the default. Setting also persists, and always lands on `/`.
 */
export function useView() {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  // localStorage is only readable after hydration; before that the default (or URL) view renders.
  const hydrated = useHydrated()
  const view = resolveView(params.get("view"), hydrated ? readStoredView() : null)

  const setView = useCallback(
    (next: ViewMode) => {
      storeView(next)
      const base = pathname === "/" ? params : new URLSearchParams()
      const href = `/?${withView(new URLSearchParams(base.toString()), next).toString()}`
      if (pathname === "/") router.replace(href, { scroll: false })
      else router.push(href)
    },
    [params, pathname, router],
  )
  return { view, setView }
}

/** Segmented list / shelf / library control. Drop it anywhere; it talks to the URL itself. */
export function ViewSwitcher({ className }: { className?: string }) {
  const { view, setView } = useView()
  return (
    <div role="group" aria-label="Collection view" className={cn("relative inline-flex border border-input bg-muted p-0.5", className)}>
      {VIEWS.map((v) => {
        const Icon = ICONS[v]
        const active = v === view
        return (
          <Tooltip key={v}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-pressed={active}
                  aria-label={`${VIEW_LABELS[v]} view`}
                  aria-keyshortcuts={VIEW_KEYS[v]}
                  onClick={() => setView(v)}
                  className={cn(
                    "relative inline-flex h-8 min-w-9 items-center justify-center gap-1.5 px-2.5 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring touch:h-11 touch:min-w-11",
                    active && "text-foreground",
                  )}
                />
              }
            >
              {active && (
                <motion.span
                  layoutId="view-switcher-active"
                  transition={spring.snappy}
                  className="absolute inset-0 border border-border bg-card shadow-paper after:absolute after:inset-x-1.5 after:bottom-0 after:h-0.5 after:bg-brass"
                />
              )}
              <Icon className="relative size-4" aria-hidden="true" />
              <span className="relative">{VIEW_LABELS[v]}</span>
            </TooltipTrigger>
            <TooltipContent className="touch:hidden">
              {VIEW_LABELS[v]} view <Kbd>{VIEW_KEYS[v]}</Kbd>
            </TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}
