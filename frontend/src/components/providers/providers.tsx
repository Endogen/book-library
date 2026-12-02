"use client"

import { MotionConfig } from "motion/react"
import { ThemeProvider } from "next-themes"
import type { ReactNode } from "react"
import { CommandPaletteProvider } from "@/components/shell/command-palette"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AuthUiProvider } from "@/features/auth/auth-ui"
import { QueryProvider } from "./query-provider"

/** Every app-wide context in one place. Order matters: query -> auth UI -> palette. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <MotionConfig reducedMotion="user">
        <QueryProvider>
          <TooltipProvider delay={250}>
            <AuthUiProvider>
              <CommandPaletteProvider>{children}</CommandPaletteProvider>
              <Toaster />
            </AuthUiProvider>
          </TooltipProvider>
        </QueryProvider>
      </MotionConfig>
    </ThemeProvider>
  )
}
