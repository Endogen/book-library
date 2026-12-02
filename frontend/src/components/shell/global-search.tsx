"use client"

import { Search, X } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { useDebouncedCallback } from "@/hooks/use-debounced-callback"
import { cn } from "@/lib/utils"

const DEBOUNCE_MS = 250

/** Target URL for a search: keeps other params on `/`, starts clean from any other page. */
export function searchHref(pathname: string, current: URLSearchParams, q: string): string {
  const next = new URLSearchParams(pathname === "/" ? current : undefined)
  const trimmed = q.trim()
  if (trimmed) next.set("q", trimmed)
  else next.delete("q")
  const qs = next.toString()
  return qs ? `/?${qs}` : "/"
}

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)
}

/** Header search: debounced, URL is the source of truth (`?q=`), always lands on the collection. */
export function GlobalSearch({ className }: { className?: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const urlQ = params.get("q") ?? ""
  const [value, setValue] = useState(urlQ)
  const lastSent = useRef(urlQ)
  const input = useRef<HTMLInputElement>(null)

  // Follow external URL changes (chip removal, back button) without clobbering typing.
  useEffect(() => {
    if (urlQ !== lastSent.current) {
      lastSent.current = urlQ
      setValue(urlQ)
    }
  }, [urlQ])

  // "/" focuses search from anywhere outside a text field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return
      e.preventDefault()
      input.current?.focus()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const commit = (q: string) => {
    lastSent.current = q.trim()
    const href = searchHref(pathname, new URLSearchParams(params.toString()), q)
    if (pathname === "/") router.replace(href, { scroll: false })
    else router.push(href, { scroll: false })
  }
  const commitDebounced = useDebouncedCallback(commit, DEBOUNCE_MS)

  return (
    <div role="search" className={cn("group relative", className)}>
      <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={input}
        type="search"
        role="searchbox"
        aria-label="Search the collection"
        placeholder="Search title, author, tag…"
        value={value}
        autoComplete="off"
        onChange={(e) => {
          setValue(e.target.value)
          commitDebounced(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(value)
          if (e.key === "Escape") input.current?.blur()
        }}
        className="h-9 w-full border border-input bg-paper-raised pr-9 pl-9 text-sm shadow-[inset_0_1px_2px_rgb(var(--shadow-rgb)/0.07)] outline-none transition-[border-color,box-shadow] [appearance:textfield] placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 touch:h-11 dark:bg-sunken/60 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setValue("")
            commit("")
            input.current?.focus()
          }}
          className="absolute top-1/2 right-1 inline-flex size-7 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground touch:size-10"
        >
          <X className="size-4" />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 border border-border px-1.5 font-mono text-[0.625rem] text-muted-foreground md:block">/</kbd>
      )}
    </div>
  )
}
