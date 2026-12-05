"use client"

import { useRoutePath } from "@/hooks/use-route-path"
import { Command as CommandIcon, Plus } from "lucide-react"
import Link from "next/link"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useAuth } from "@/lib/api/hooks"
import { cn } from "@/lib/utils"
import { Brand } from "./brand"
import { useCommandPalette } from "./command-palette"
import { GlobalSearch } from "./global-search"
import { isActive, navItemsFor } from "./nav"
import { ThemeToggle } from "./theme-toggle"

function DesktopNav({ pathname, authenticated }: { pathname: string; authenticated: boolean }) {
  return (
    <nav aria-label="Primary" className="hidden shrink-0 items-center gap-1 md:flex">
      {navItemsFor(authenticated).map((item) => {
        const active = isActive(item, pathname)
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative px-3 py-2 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              active && "text-foreground after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:bg-brass",
            )}
          >
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}

function PaletteButton() {
  const palette = useCommandPalette()
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="Open command palette" onClick={palette.open} className="hidden lg:inline-flex" />}>
        <CommandIcon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>Command palette · Ctrl/⌘ K</TooltipContent>
    </Tooltip>
  )
}

/** What the app puts into the header: the shell knows where things go, not which feature they come from. */
interface TopBarProps {
  /** Auth menu, last in the row. */
  authMenu: ReactNode
  /** View switcher for the collection page, shown in the row from `xl` up. */
  viewSwitcher: ReactNode
  /** The same switcher laid out full width, shown in its own row below `xl`. */
  compactViewSwitcher: ReactNode
}

/** Sticky header. Desktop: brand · nav · search · view switcher · actions. Mobile: brand · search · actions (+ view switcher row). */
export function TopBar({ authMenu, viewSwitcher, compactViewSwitcher }: TopBarProps) {
  const pathname = useRoutePath()
  const { authenticated } = useAuth()
  const onCollection = pathname === "/"
  return (
    <header className="safe-pt sticky top-0 z-40 border-b border-border bg-background/90 shadow-[0_1px_0_rgb(var(--shadow-rgb)/0.04)] backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex h-14 max-w-[1680px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Brand />
        <DesktopNav pathname={pathname} authenticated={authenticated} />
        {/* The search is the one item that gives: it takes the row's spare width up to its size, and shrinks first when
            the row is full, so a longer nav or wider fonts never push the header past the page. */}
        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
          <GlobalSearch className="min-w-0 flex-1 md:min-w-32 md:max-w-44 lg:max-w-60 xl:max-w-72" />
          {onCollection && viewSwitcher}
          {authenticated && (
            <Button size="sm" variant="brass" className="hidden md:inline-flex" render={<Link href="/add" />} nativeButton={false}>
              <Plus aria-hidden="true" /> <span className="hidden xl:inline">Add book</span><span className="sr-only xl:hidden">Add book</span>
            </Button>
          )}
          <PaletteButton />
          <ThemeToggle />
          {authMenu}
        </div>
      </div>
      {onCollection && (
        <div className="flex justify-center border-t border-border px-4 py-2 xl:hidden">
          {compactViewSwitcher}
        </div>
      )}
    </header>
  )
}
