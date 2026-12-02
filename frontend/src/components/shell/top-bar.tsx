"use client"

import { Command as CommandIcon, Plus } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AuthMenu } from "@/features/auth/auth-menu"
import { ViewSwitcher } from "@/features/collection/view-switcher"
import { useAuth } from "@/lib/api/hooks"
import { cn } from "@/lib/utils"
import { Brand } from "./brand"
import { useCommandPalette } from "./command-palette"
import { GlobalSearch } from "./global-search"
import { NAV_ITEMS, isActive } from "./nav"
import { ThemeToggle } from "./theme-toggle"

function DesktopNav({ pathname }: { pathname: string }) {
  return (
    <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
      {NAV_ITEMS.map((item) => {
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

/** Sticky header. Desktop: brand · nav · search · view switcher · actions. Mobile: brand · search · actions (+ view switcher row). */
export function TopBar() {
  const pathname = usePathname()
  const { authenticated } = useAuth()
  const onCollection = pathname === "/"
  return (
    <header className="safe-pt sticky top-0 z-40 border-b border-border bg-background/90 shadow-[0_1px_0_rgb(var(--shadow-rgb)/0.04)] backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex h-14 max-w-[1680px] items-center gap-3 px-4 sm:px-6 lg:px-8">
        <Brand />
        <DesktopNav pathname={pathname} />
        <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 md:flex-none">
          <GlobalSearch className="min-w-0 flex-1 md:w-44 md:flex-none lg:w-60 xl:w-72" />
          {onCollection && <ViewSwitcher className="hidden xl:inline-flex" />}
          {authenticated && (
            <Button size="sm" variant="brass" className="hidden md:inline-flex" render={<Link href="/add" />} nativeButton={false}>
              <Plus aria-hidden="true" /> <span className="hidden xl:inline">Add book</span><span className="sr-only xl:hidden">Add book</span>
            </Button>
          )}
          <PaletteButton />
          <ThemeToggle />
          <AuthMenu />
        </div>
      </div>
      {onCollection && (
        <div className="flex justify-center border-t border-border px-4 py-2 xl:hidden">
          <ViewSwitcher className="w-full justify-between [&>button]:flex-1" />
        </div>
      )}
    </header>
  )
}
