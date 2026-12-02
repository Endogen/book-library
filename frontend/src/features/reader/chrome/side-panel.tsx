"use client"

import { Bookmark, ListTree, Search, Trash2 } from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import type { Anchor } from "../storage"
import type { SearchHit, TocEntry } from "../sources/types"

export type PanelTab = "contents" | "search" | "bookmarks"

export interface BookmarkRow {
  id: string
  label: string
  /** 1-based page number in the current layout, or null while not laid out. */
  page: number | null
  anchor: Anchor
}

interface SidePanelProps {
  open: boolean
  tab: PanelTab
  onTab: (tab: PanelTab) => void
  onOpenChange: (open: boolean) => void
  toc: TocEntry[]
  currentTocId: string | null
  onGo: (anchor: Anchor) => void
  searchSupported: boolean
  query: string
  onQuery: (q: string) => void
  hits: SearchHit[]
  searching: boolean
  bookmarks: BookmarkRow[]
  onRemoveBookmark: (id: string) => void
}

const ROW = "flex min-h-11 w-full items-baseline gap-3 border-b border-border px-4 py-2.5 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent outline-none"

function Contents({ toc, currentId, onGo }: { toc: TocEntry[]; currentId: string | null; onGo: (a: Anchor) => void }) {
  if (toc.length === 0) return <p className="px-4 py-6 text-sm text-muted-foreground">This book has no table of contents.</p>
  return (
    <ol>
      {toc.map((entry) => (
        <li key={entry.id}>
          <button type="button" className={cn(ROW, entry.id === currentId && "bg-accent font-medium")} style={{ paddingLeft: `${1 + entry.level * 1.1}rem` }} onClick={() => onGo(entry.anchor)} aria-current={entry.id === currentId ? "location" : undefined}>
            <span className="font-display">{entry.label}</span>
          </button>
        </li>
      ))}
    </ol>
  )
}

function SearchTab({ props }: { props: SidePanelProps }) {
  const { searchSupported, query, onQuery, hits, searching, onGo } = props
  if (!searchSupported) return <p className="px-4 py-6 text-sm text-muted-foreground">Searching inside the book is available for text, Markdown and EPUB books.</p>
  return (
    <div>
      <div className="p-4">
        <label htmlFor="reader-search" className="sr-only">
          Search in this book
        </label>
        <input
          id="reader-search"
          type="search"
          value={query}
          autoFocus
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Search in this book"
          className="h-11 w-full border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <p className="mt-2 text-xs text-muted-foreground" role="status" aria-live="polite">
          {query.trim().length < 2 ? "Type at least two letters." : searching ? "Searching…" : hits.length === 0 ? "No matches." : `${hits.length}${hits.length >= 200 ? "+" : ""} matches`}
        </p>
      </div>
      <ul>
        {hits.map((hit, i) => (
          <li key={`${i}-${JSON.stringify(hit.anchor)}`}>
            <button type="button" className={cn(ROW, "flex-col gap-0.5")} onClick={() => onGo(hit.anchor)}>
              <span className="text-[0.8125rem] leading-snug">…{hit.snippet}…</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Bookmarks({ rows, onGo, onRemove }: { rows: BookmarkRow[]; onGo: (a: Anchor) => void; onRemove: (id: string) => void }) {
  if (rows.length === 0)
    return <p className="px-4 py-6 text-sm text-muted-foreground">No bookmarks yet. Press B, or use the ribbon button, to mark the page you are on.</p>
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.id} className="flex items-stretch border-b border-border">
          <button type="button" className={cn(ROW, "border-b-0")} onClick={() => onGo(row.anchor)}>
            <span className="numeric w-10 shrink-0 text-xs text-brass-text">{row.page ? `p. ${row.page}` : "—"}</span>
            <span className="font-display">{row.label || "Bookmark"}</span>
          </button>
          <button type="button" aria-label={`Remove bookmark ${row.label || row.page || ""}`} onClick={() => onRemove(row.id)} className="grid w-11 shrink-0 place-items-center text-muted-foreground hover:bg-accent hover:text-destructive">
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Contents, search and bookmarks in one drawer. */
export function SidePanel(props: SidePanelProps) {
  const { open, tab, onTab, onOpenChange } = props
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="gap-0 p-0 data-[side=left]:w-[88%] data-[side=left]:sm:max-w-md">
        <SheetHeader className="gap-3 border-b border-border p-4 pr-14">
          <SheetTitle>In this book</SheetTitle>
          <SheetDescription className="sr-only">Table of contents, search and bookmarks</SheetDescription>
          <Tabs value={tab} onValueChange={(v) => onTab(v as PanelTab)}>
            <TabsList className="w-full">
              <TabsTrigger value="contents">
                <ListTree aria-hidden="true" /> Contents
              </TabsTrigger>
              <TabsTrigger value="search">
                <Search aria-hidden="true" /> Search
              </TabsTrigger>
              <TabsTrigger value="bookmarks">
                <Bookmark aria-hidden="true" /> Marks
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {tab === "contents" && <Contents toc={props.toc} currentId={props.currentTocId} onGo={props.onGo} />}
          {tab === "search" && <SearchTab props={props} />}
          {tab === "bookmarks" && <Bookmarks rows={props.bookmarks} onGo={props.onGo} onRemove={props.onRemoveBookmark} />}
        </div>
      </SheetContent>
    </Sheet>
  )
}
