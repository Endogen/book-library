"use client"

import type { ReactNode } from "react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { useMediaQuery } from "@/hooks/use-media-query"
import { PreviewCloseContext } from "./use-preview-nav"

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
  const change = (open: boolean) => !open && onClose()
  return (
    <PreviewCloseContext.Provider value={onClose}>
      {roomy ? (
        <Dialog open onOpenChange={change}>
          <DialogContent className="max-h-[min(92dvh,44rem)] gap-0 overflow-y-auto p-0 sm:max-w-3xl" aria-describedby={undefined}>
            <DialogTitle className="sr-only">{label}</DialogTitle>
            <DialogDescription className="sr-only">Book preview. Use the left and right arrow keys to browse neighbouring books.</DialogDescription>
            {children}
          </DialogContent>
        </Dialog>
      ) : (
        <Drawer open onOpenChange={change} showSwipeHandle>
          <DrawerContent className="max-h-[92dvh]">
            <DrawerTitle className="sr-only">{label}</DrawerTitle>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">{children}</div>
          </DrawerContent>
        </Drawer>
      )}
    </PreviewCloseContext.Provider>
  )
}
