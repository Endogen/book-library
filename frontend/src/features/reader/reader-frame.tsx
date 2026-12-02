"use client"

import type { CSSProperties, ReactNode, Ref } from "react"
import { createPortal } from "react-dom"
import { useHydrated } from "@/hooks/use-hydrated"
import { cn } from "@/lib/utils"
import { THEMES, type ReaderPrefs } from "./engine/prefs"
import { typographyVars } from "./engine/typography"
import { atkinson } from "./fonts"
import "./reader.css"

interface FrameProps {
  prefs: ReaderPrefs
  label: string
  rootRef?: Ref<HTMLDivElement>
  children: ReactNode
  onPointerMove?: () => void
  onFocusCapture?: () => void
}

/** The reading room: a desk in the reader's theme colour that covers the app chrome. */
export function ReaderFrame({ prefs, label, rootRef, children, onPointerMove, onFocusCapture }: FrameProps) {
  const hydrated = useHydrated()
  const style = { ...typographyVars(prefs), backgroundColor: THEMES[prefs.theme].desk } as CSSProperties
  // Portalled to <body>: the page template animates `transform`, which would turn this fixed layer into a zero-height box.
  if (!hydrated) return null
  return createPortal(
    <div
      ref={rootRef}
      role="region"
      aria-label={label}
      tabIndex={-1}
      onPointerMove={onPointerMove}
      onFocusCapture={onFocusCapture}
      className={cn("rd-root fixed inset-0 z-[45] overflow-hidden text-[var(--rd-ink)] outline-none", atkinson.variable, prefs.theme === "night" && "rd-night")}
      style={style}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: "radial-gradient(ellipse 70% 60% at 50% 46%, rgb(255 255 255 / 0.1), transparent 70%), radial-gradient(ellipse 120% 90% at 50% 50%, transparent 55%, rgb(0 0 0 / 0.38)), var(--texture-noise)",
          backgroundBlendMode: prefs.theme === "night" ? "screen, normal, soft-light" : "soft-light, normal, multiply",
        }}
      />
      {children}
    </div>,
    document.body,
  )
}
