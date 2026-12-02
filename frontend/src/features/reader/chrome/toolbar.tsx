"use client"

import { ArrowLeft, BookmarkCheck, BookmarkPlus, FileText, ListTree, Maximize2, Minimize2, Search } from "lucide-react"
import type { Dispatch } from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import type { PrefsAction, ReaderPrefs } from "../engine/prefs"
import { ChromeButton } from "./chrome-button"
import type { PanelTab } from "./side-panel"
import { SettingsPopover } from "./settings-popover"

export interface FileOption {
  id: string
  filename: string
  kind: string
}

interface ToolbarProps {
  visible: boolean
  title: string
  subtitle: string
  backHref: string
  bookmarked: boolean
  onBookmark: () => void
  onPanel: (tab: PanelTab) => void
  fullscreen: boolean
  onFullscreen: () => void
  prefs: ReaderPrefs
  dispatch: Dispatch<PrefsAction>
  files: FileOption[]
  fileId: string
  onFile: (id: string) => void
  /** Text settings only make sense for reflowable documents. */
  reflowable: boolean
}

function FileSwitcher({ files, fileId, onFile }: Pick<ToolbarProps, "files" | "fileId" | "onFile">) {
  if (files.length < 2) return null
  return (
    <Popover>
      <PopoverTrigger render={<ChromeButton label="Choose another file" />}>
        <FileText aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-0 p-0">
        <p className="eyebrow border-b border-border p-3">Digital copies</p>
        <ul>
          {files.map((f) => (
            <li key={f.id}>
              <button type="button" aria-current={f.id === fileId} onClick={() => onFile(f.id)} className={cn("flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent", f.id === fileId && "bg-accent font-medium")}>
                <span className="w-10 text-xs font-semibold tracking-wider text-brass-text uppercase">{f.kind}</span>
                <span className="min-w-0 truncate">{f.filename}</span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

/** Auto-hiding top bar: back, title and the reading tools. */
export function Toolbar(props: ToolbarProps) {
  const { visible, title, subtitle, backHref, bookmarked, onBookmark, onPanel, fullscreen, onFullscreen, prefs, dispatch, reflowable } = props
  return (
    <header
      className={cn(
        "rd-chrome safe-pt absolute inset-x-0 top-0 z-10 border-b border-[var(--rd-rule)] transition-[transform,opacity] duration-300 ease-[var(--ease-paper)]",
        visible ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-full opacity-0 focus-within:pointer-events-auto focus-within:translate-y-0 focus-within:opacity-100",
      )}
    >
      <div className="flex h-14 items-center gap-0.5 px-1.5 sm:px-3">
        <a
          href={backHref}
          aria-label={`Close the book and return to ${title}`}
          title="Close book (Esc)"
          className="relative inline-grid h-11 shrink-0 place-items-center px-3 text-[var(--rd-ink)] outline-none hover:bg-[color-mix(in_oklab,var(--rd-ink)_10%,transparent)] focus-visible:ring-2 focus-visible:ring-[var(--rd-accent)]"
        >
          <ArrowLeft className="size-[1.15rem]" aria-hidden="true" />
        </a>
        <div className="min-w-0 flex-1 px-2">
          <p className="truncate font-display text-[0.95rem] leading-tight font-medium">{title}</p>
          <p className="truncate text-[0.7rem] tracking-wide text-[var(--rd-muted)]">{subtitle}</p>
        </div>
        <ChromeButton label="Contents (T)" onClick={() => onPanel("contents")}>
          <ListTree aria-hidden="true" />
        </ChromeButton>
        <ChromeButton label="Search in book (/)" onClick={() => onPanel("search")}>
          <Search aria-hidden="true" />
        </ChromeButton>
        <ChromeButton label={bookmarked ? "Remove bookmark (B)" : "Bookmark this page (B)"} active={bookmarked} onClick={onBookmark}>
          {bookmarked ? <BookmarkCheck aria-hidden="true" /> : <BookmarkPlus aria-hidden="true" />}
        </ChromeButton>
        {reflowable && <SettingsPopover prefs={prefs} dispatch={dispatch} />}
        <FileSwitcher files={props.files} fileId={props.fileId} onFile={props.onFile} />
        <ChromeButton label={fullscreen ? "Exit full screen (F)" : "Full screen (F)"} onClick={onFullscreen} className="hidden sm:inline-grid">
          {fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        </ChromeButton>
      </div>
    </header>
  )
}
