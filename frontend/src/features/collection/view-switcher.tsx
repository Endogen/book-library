"use client"

import { LayoutGrid, Rows3, StretchHorizontal, type LucideIcon } from "lucide-react"
import { motion } from "motion/react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useId } from "react"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useHydrated } from "@/hooks/use-hydrated"
import { useSettings } from "@/lib/api/hooks"
import { spring } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { VIEW_KEYS } from "./view-shortcuts"
import { FALLBACK_VIEW, VIEWS, VIEW_LABELS, readStoredView, resolveView, storeView, withView, type ViewMode } from "./view"

const ICONS: Record<ViewMode, LucideIcon> = { list: Rows3, shelf: StretchHorizontal, library: LayoutGrid }

/**
 * Current collection view + setter. URL `?view=` wins, then the view this device remembers (localStorage),
 * then the account's default view (`GET /settings`, public, so visitors get it too), then the app default.
 * Setting also persists on this device, and always lands on `/`.
 */
export function useView(serverDefault?: ViewMode) {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  // localStorage is only readable after hydration; before that the default (or URL) view renders.
  const hydrated = useHydrated()
  // `serverDefault` is the default the server already fetched: the settings query has no data while rendering on the server, and
  // the client's own copy must not be used before hydration has finished (it can be newer than the HTML it hydrates).
  const settings = useSettings().data?.ui.default_view
  const accountDefault = (hydrated ? settings : undefined) ?? serverDefault ?? FALLBACK_VIEW
  const view = resolveView(params.get("view"), hydrated ? readStoredView() : null, accountDefault)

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

/**
 * Segmented list / shelf / library control. Drop it anywhere; it talks to the URL itself.
 * The top bar renders two (wide screens and compact, one of them hidden by CSS), and the sliding highlight is a shared layout
 * element: both must not share one `layoutId`, or motion treats the hidden copy as the highlight's other end and fades the
 * visible one out.
 */
export function ViewSwitcher({ className }: { className?: string }) {
  const { view, setView } = useView()
  const pillId = `view-pill-${useId()}`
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
                  layoutId={pillId}
                  data-view-pill=""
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
