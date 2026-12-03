"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react"
import { CommandDialog } from "@/components/ui/command"

interface PaletteApi {
  open: () => void
  toggle: () => void
}
const PaletteContext = createContext<PaletteApi | null>(null)

export function useCommandPalette(): PaletteApi {
  const ctx = useContext(PaletteContext)
  if (!ctx) throw new Error("useCommandPalette must be used inside <CommandPaletteProvider>")
  return ctx
}

const isPaletteShortcut = (e: KeyboardEvent) => e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)

/** What the palette's content receives: call `onDone` to close the palette. */
export interface PaletteBodyProps {
  onDone: () => void
}

/**
 * ⌘/Ctrl-K palette dialog. The shell owns the shortcut and the dialog; what is listed inside (`Body`) is composed by the
 * app (src/app/command-palette-body.tsx), because the commands come from the features.
 */
export function CommandPaletteProvider({ children, Body }: { children: ReactNode; Body: ComponentType<PaletteBodyProps> }) {
  const [open, setOpen] = useState(false)
  const api = useMemo<PaletteApi>(() => ({ open: () => setOpen(true), toggle: () => setOpen((o) => !o) }), [])
  const close = useCallback(() => setOpen(false), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPaletteShortcut(e)) return
      e.preventDefault()
      setOpen((o) => !o)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  return (
    <PaletteContext.Provider value={api}>
      {children}
      <CommandDialog open={open} onOpenChange={setOpen} title="Command palette" description="Search books or jump anywhere" className="sm:max-w-lg">
        {open && <Body onDone={close} />}
      </CommandDialog>
    </PaletteContext.Provider>
  )
}
