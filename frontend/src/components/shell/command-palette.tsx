"use client"

import { useQuery } from "@tanstack/react-query"
import { BookOpen, LogIn, LogOut, Monitor, Moon, Plus, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { toast } from "sonner"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command"
import { useAuthUi } from "@/features/auth/auth-ui"
import { QuickQueryGroup } from "@/features/analytics/palette/quick-query"
import { VIEWS, VIEW_LABELS, storeView, withView, type ViewMode } from "@/features/collection/view"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { useAuth } from "@/lib/api/hooks"
import { booksApi } from "@/lib/api/resources"
import { qk } from "@/lib/api/keys"
import { emptyFilters } from "@/lib/filters/codec"
import { NAV_ITEMS } from "./nav"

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

function useBookResults(text: string) {
  const q = useDebouncedValue(text.trim(), 200)
  const filters = useMemo(() => ({ ...emptyFilters(), q }), [q])
  return useQuery({
    queryKey: qk.books.list(filters),
    queryFn: ({ signal }) => booksApi.list(filters, { limit: 6, offset: 0 }, signal),
    enabled: q.length >= 2,
    staleTime: 15_000,
  })
}

function PaletteBody({ onDone }: { onDone: () => void }) {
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
          {NAV_ITEMS.map((item) => (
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

/** ⌘/Ctrl-K palette: navigate, switch view, search books, theme, account. */
export function CommandPaletteProvider({ children }: { children: ReactNode }) {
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
        {open && <PaletteBody onDone={close} />}
      </CommandDialog>
    </PaletteContext.Provider>
  )
}
