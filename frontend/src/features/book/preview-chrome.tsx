"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { useMediaQuery } from "@/hooks/use-media-query"
import { cn } from "@/lib/utils"
import { PreviewCloseContext } from "./use-preview-nav"

/** The drawer's swipe handle laid over the content (positioned against the fixed popup), with a bar that shows on the cover band. */
const FLOATING_HANDLE =
  "*:data-[slot=drawer-swipe-handle]:absolute *:data-[slot=drawer-swipe-handle]:inset-x-0 *:data-[slot=drawer-swipe-handle]:top-0 *:data-[slot=drawer-swipe-handle]:after:bg-foreground/30"

interface ChromeProps {
  onClose: () => void
  children: ReactNode
  label: string
}

/**
 * The frame of the preview: a centred dialog on tablets and desktops, a bottom drawer you can pull down on phones.
 * Both `/?book=<id>` and the intercepted `/books/[id]` route use it.
 */
export function PreviewModal({ onClose, children, label }: ChromeProps) {
  const roomy = useMediaQuery("(min-width: 640px)", true)
  // The host removes this component the moment the URL loses `?book=`, which would cut the exit animation (and the dimmed
  // backdrop with it) off in a single frame. So closing is two steps: play the exit, then tell the host.
  const [open, setOpen] = useState(true)
  const finished = useRef(false)
  const finish = useCallback(() => {
    if (finished.current) return
    finished.current = true
    onClose()
  }, [onClose])
  const requestClose = useCallback(() => setOpen(false), [])
  const complete = (isOpen: boolean) => !isOpen && finish()
  // Safety net: if the exit never reports completion (no animation, tab hidden), still close.
  useEffect(() => {
    if (open) return
    const t = window.setTimeout(finish, 700)
    return () => window.clearTimeout(t)
  }, [open, finish])
  const change = (next: boolean) => !next && requestClose()
  return (
    <PreviewCloseContext.Provider value={requestClose}>
      {roomy ? (
        <Dialog open={open} onOpenChange={change} onOpenChangeComplete={complete}>
          <DialogContent className="max-h-[min(92dvh,44rem)] gap-0 overflow-y-auto overflow-x-hidden p-0 sm:max-w-3xl" aria-describedby={undefined}>
            <DialogTitle className="sr-only">{label}</DialogTitle>
            <DialogDescription className="sr-only">Book preview. Use the left and right arrow keys to browse neighbouring books.</DialogDescription>
            {children}
          </DialogContent>
        </Dialog>
      ) : (
        <Drawer open={open} onOpenChange={change} onOpenChangeComplete={complete} showSwipeHandle>
          {/* The swipe handle floats over the top of the cover band instead of taking a band of its own, which read as empty
              space above the cover (in the dark theme `bg-muted` is all but the popover's colour, so the bar was invisible). */}
          <DrawerContent className={cn("max-h-[92dvh]", FLOATING_HANDLE)}>
            <DrawerTitle className="sr-only">{label}</DrawerTitle>
            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-[env(safe-area-inset-bottom)]">{children}</div>
          </DrawerContent>
        </Drawer>
      )}
    </PreviewCloseContext.Provider>
  )
}
