"use client"

import dynamic from "next/dynamic"
import { ThemeProvider } from "next-themes"
import { useEffect, type ReactNode } from "react"
import { QueryProvider } from "@/components/providers/query-provider"
import { CommandPaletteProvider } from "@/components/shell/command-palette"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AuthUiProvider } from "@/features/auth"
import { AppearanceRoot } from "@/features/settings"
import { useRefetchWhenViewerChanges } from "@/lib/api/hooks"
import { PaletteBody } from "./command-palette-body"

/** Marks <html data-hydrated> once React owns the page: e2e tests (and any "is it interactive yet" check) wait for it. */
function HydrationFlag() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = "true"
  }, [])
  return null
}

/** Refetches what the server rendered for a visitor once the viewer is known to be the owner (and back on sign-out). */
function ViewerSync() {
  useRefetchWhenViewerChanges()
  return null
}

/**
 * The browser-only demo holds the app back until its in-browser API is up (src/demo). The test is written out here, not
 * imported, so a bundler sees it is false in every other build and leaves the demo's code, mock API included, out.
 */
const DemoGate = process.env.NEXT_PUBLIC_DEMO === "1" ? dynamic(() => import("@/demo/demo-gate").then((m) => m.DemoGate)) : null

/** Every app-wide context in one place (the composition root: it may name features, the shell may not). Order matters: query -> auth UI -> palette. */
export function Providers({ children }: { children: ReactNode }) {
  const app = (
    <QueryProvider>
      <ViewerSync />
      <TooltipProvider delay={250}>
        <AuthUiProvider>
          <CommandPaletteProvider Body={PaletteBody}>{children}</CommandPaletteProvider>
          <Toaster />
        </AuthUiProvider>
      </TooltipProvider>
    </QueryProvider>
  )
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <AppearanceRoot>
        <HydrationFlag />
        {DemoGate ? <DemoGate>{app}</DemoGate> : app}
      </AppearanceRoot>
    </ThemeProvider>
  )
}
