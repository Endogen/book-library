"use client"

import { useQuery } from "@tanstack/react-query"
import { BookmarkPlus, BookOpen, LogIn, LogOut, Monitor, Moon, Plus, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command"
import { QuickQueryGroup } from "@/features/analytics"
import { useAuthUi } from "@/features/auth"
import { VIEWS, VIEW_LABELS, storeView, withView, type ViewMode } from "@/features/collection"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { useAuth } from "@/lib/api/hooks"
import { booksApi } from "@/lib/api/resources"
import { qk } from "@/lib/api/keys"
import { emptyFilters } from "@/lib/filters/codec"
import { navItemsFor } from "@/components/shell/nav"
import type { PaletteBodyProps } from "@/components/shell/command-palette"

export function useBookResults(text: string) {
  const q = useDebouncedValue(text.trim(), 200)
  return useQuery({
    queryKey: qk.books.search(q),
    queryFn: ({ signal }) => booksApi.list({ ...emptyFilters(), q }, { limit: 6, offset: 0 }, signal),
    enabled: q.length >= 2,
    staleTime: 15_000,
  })
}

/** The palette's content: books, analytics questions, navigation, view, theme and account commands, each from the feature that owns it. */
export function PaletteBody({ onDone }: PaletteBodyProps) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const { setTheme } = useTheme()
  const { authenticated, logout } = useAuth()
  const { openLogin } = useAuthUi()
  const [text, setText] = useState("")
  const results = useBookResults(text)

  const go = (href: string) => {
    onDone()
    router.push(href)
  }
  const switchView = (view: ViewMode) => {
    storeView(view)
    const base = pathname === "/" ? params.toString() : ""
    go(`/?${withView(new URLSearchParams(base), view).toString()}`)
  }
  const run = (fn: () => void) => () => {
    onDone()
    fn()
  }

  return (
    <Command label="Command palette" className="[&_[cmdk-group-heading]]:eyebrow">
      <CommandInput placeholder="Search books, jump to a page, switch view…" value={text} onValueChange={setText} />
      <CommandList>
        <CommandEmpty>Nothing matches “{text}”.</CommandEmpty>
        {results.data && results.data.items.length > 0 && (
          <>
            <CommandGroup heading="Books">
              {results.data.items.map((b) => (
                <CommandItem key={b.id} value={`book-${b.id}`} forceMount onSelect={() => go(`/?book=${encodeURIComponent(b.id)}`)}>
                  <BookOpen aria-hidden="true" />
                  <span className="truncate font-display">{b.title}</span>
                  <span className="truncate text-xs text-muted-foreground">{b.authors.join(", ")}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}
        <QuickQueryGroup text={text} onGo={go} />
        <CommandGroup heading="Go to">
          {navItemsFor(authenticated).map((item) => (
            <CommandItem key={item.href} value={`go ${item.label}`} onSelect={() => go(item.href)}>
              <item.icon aria-hidden="true" />
              {item.label}
            </CommandItem>
          ))}
          {authenticated && (
            <CommandItem value="go add a book" onSelect={() => go("/add")}>
              <Plus aria-hidden="true" /> Add a book
            </CommandItem>
          )}
          {authenticated && (
            <CommandItem value="go add to wishlist wanted book" onSelect={() => go("/wishlist?add=isbn")}>
              <BookmarkPlus aria-hidden="true" /> Add to wishlist
            </CommandItem>
          )}
        </CommandGroup>
        <CommandGroup heading="View">
          {VIEWS.map((v) => (
            <CommandItem key={v} value={`view ${VIEW_LABELS[v]}`} onSelect={() => switchView(v)}>
              {VIEW_LABELS[v]} view
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Appearance">
          <CommandItem value="theme light paper" onSelect={run(() => setTheme("light"))}>
            <Sun aria-hidden="true" /> Light — paper
          </CommandItem>
          <CommandItem value="theme dark night reading room" onSelect={run(() => setTheme("dark"))}>
            <Moon aria-hidden="true" /> Dark — reading room
          </CommandItem>
          <CommandItem value="theme system" onSelect={run(() => setTheme("system"))}>
            <Monitor aria-hidden="true" /> Follow system
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading="Account">
          {authenticated ? (
            <CommandItem value="account sign out" onSelect={run(() => logout.mutate(undefined, { onSuccess: () => toast.success("Signed out.") }))}>
              <LogOut aria-hidden="true" /> Sign out
            </CommandItem>
          ) : (
            <CommandItem value="account sign in" onSelect={run(openLogin)}>
              <LogIn aria-hidden="true" /> Sign in
              <CommandShortcut>owner</CommandShortcut>
            </CommandItem>
          )}
        </CommandGroup>
      </CommandList>
    </Command>
  )
}
