"use client"

import { ThemeProvider } from "next-themes"
import { useEffect, type ReactNode } from "react"
import { CommandPaletteProvider } from "@/components/shell/command-palette"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AuthUiProvider } from "@/features/auth/auth-ui"
import { AppearanceRoot } from "@/features/settings/appearance/appearance-root"
import { QueryProvider } from "./query-provider"

/** Marks <html data-hydrated> once React owns the page: e2e tests (and any "is it interactive yet" check) wait for it. */
function HydrationFlag() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = "true"
  }, [])
  return null
}

/** Every app-wide context in one place. Order matters: query -> auth UI -> palette. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <AppearanceRoot>
        <HydrationFlag />
        <QueryProvider>
          <TooltipProvider delay={250}>
            <AuthUiProvider>
              <CommandPaletteProvider>{children}</CommandPaletteProvider>
              <Toaster />
            </AuthUiProvider>
          </TooltipProvider>
        </QueryProvider>
      </AppearanceRoot>
    </ThemeProvider>
  )
}
