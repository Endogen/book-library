"use client"

import { Monitor, Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { useHydrated } from "@/hooks/use-hydrated"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

const ORDER = ["light", "dark", "system"] as const
const LABEL = { light: "Paper (light)", dark: "Reading room (dark)", system: "Follow system" } as const
const ICON = { light: Sun, dark: Moon, system: Monitor } as const

type ThemeChoice = (typeof ORDER)[number]

function nextTheme(current: ThemeChoice): ThemeChoice {
  return ORDER[(ORDER.indexOf(current) + 1) % ORDER.length]
}

/** Cycles light -> dark -> system. Renders a neutral icon until mounted to avoid hydration mismatch. */
export function ThemeToggle() {
  const { theme = "system", setTheme } = useTheme()
  const mounted = useHydrated()
  const current: ThemeChoice = mounted && ORDER.includes(theme as ThemeChoice) ? (theme as ThemeChoice) : "system"
  const Icon = ICON[current]
  const next = nextTheme(current)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={`Theme: ${LABEL[current]}. Switch to ${LABEL[next]}`} onClick={() => setTheme(next)} />
        }
      >
        <Icon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{LABEL[current]}</TooltipContent>
    </Tooltip>
  )
}
