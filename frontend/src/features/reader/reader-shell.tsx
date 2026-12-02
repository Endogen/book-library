"use client"

import { animate, useMotionValue, useReducedMotion, type AnimationPlaybackControls } from "motion/react"
import { useCallback, useEffect, useReducer, useRef, useState, type Dispatch } from "react"
import type { Book, BookFileMeta } from "@/lib/api/schemas"
import { clothFor } from "@/lib/book-visuals"
import { BookView } from "./book/book-view"
import { BOARD } from "./book/book"
import { ProgressBar } from "./chrome/progress-bar"
import { SidePanel, type BookmarkRow, type PanelTab } from "./chrome/side-panel"
import { Toolbar, type FileOption } from "./chrome/toolbar"
import { DEFAULT_PREFS, prefsReducer, type PrefsAction, type ReaderPrefs } from "./engine/prefs"
import { ReaderFrame } from "./reader-frame"
import type { DocumentSource } from "./sources/types"
import { readerStore } from "./storage"
import { useAutoHide, useFullscreen, useReaderKeys } from "./use-chrome"
import { useDocument } from "./use-document"
import { useElementSize } from "./use-element-size"
import { currentTocEntry, isBookmarked, useBookmarks, useDocumentSearch, usePrefetch, useReaderView } from "./use-reader-state"
import { useTurn } from "./use-turn"
import { LoadingBook, ReaderMessage } from "./reader-states"

interface ShellProps {
  book: Book
  file: BookFileMeta
  files: FileOption[]
  onFile: (id: string) => void
}

function initialPrefs(): ReaderPrefs {
  const dark = typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
  return readerStore.loadPrefs({ ...DEFAULT_PREFS, theme: dark ? "night" : "paper" })
}

function usePrefs(): [ReaderPrefs, Dispatch<PrefsAction>] {
  const [prefs, dispatch] = useReducer(prefsReducer, undefined, initialPrefs)
  useEffect(() => readerStore.savePrefs(prefs), [prefs])
  return [prefs, dispatch]
}

const backHref = (book: Book) => `/books/${book.id}`
const subtitleOf = (book: Book, file: BookFileMeta) => [book.authors.join(", "), file.kind.toUpperCase()].filter(Boolean).join(" · ")

/** Opens one file of a book as a physical book. */
export function ReaderShell(props: ShellProps) {
  const [prefs, dispatch] = usePrefs()
  const doc = useDocument(props.file)
  const label = `Reading ${props.book.title}`
  if (doc.status === "ready") return <OpenBook key={props.file.id} {...props} source={doc.source} prefs={prefs} dispatch={dispatch} />
  return (
    <ReaderFrame prefs={prefs} label={label}>
      {doc.status === "loading" ? (
        <LoadingBook book={props.book} />
      ) : (
        <ReaderMessage book={props.book} file={props.file} kind={doc.status} message={doc.message} />
      )}
    </ReaderFrame>
  )
}

interface OpenProps extends ShellProps {
  source: DocumentSource
  prefs: ReaderPrefs
  dispatch: Dispatch<PrefsAction>
}

function useIntro(ready: boolean, reduced: boolean | null) {
  const intro = useMotionValue(0)
  const [done, setDone] = useState(false)
  const controls = useRef<AnimationPlaybackControls | null>(null)
  const playing = !done && !reduced
  useEffect(() => {
    if (!ready || !playing || controls.current) return
    controls.current = animate(intro, 1, { delay: 0.5, duration: 2.3, ease: "linear", onComplete: () => setDone(true) })
  }, [ready, playing, intro])
  useEffect(() => () => controls.current?.stop(), [])
  const skip = useCallback(() => {
    controls.current?.stop()
    intro.set(1)
    setDone(true)
  }, [intro])
  return { intro: playing ? intro : null, playing, skip }
}

function OpenBook({ book, file, files, onFile, source, prefs, dispatch }: OpenProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [stageRef, stage] = useElementSize<HTMLDivElement>()
  const stageNode = useRef<HTMLDivElement | null>(null)
  const view = useReaderView(source, file.id, stage, prefs)
  usePrefetch(source, view.lead, view.ready)
  const reduced = useReducedMotion()
  const bookmarks = useBookmarks(file.id)
  const search = useDocumentSearch(source)
  const [panel, setPanel] = useState<{ open: boolean; tab: PanelTab }>({ open: false, tab: "contents" })
  const chrome = useAutoHide(panel.open)
  const fullscreen = useFullscreen(rootRef)
  const { intro, playing, skip } = useIntro(view.ready, reduced)
  const [fadeKey, setFadeKey] = useState<number | null>(null)
  const cloth = clothFor(book)

  useEffect(() => rootRef.current?.focus({ preventScroll: true }), [])

  const { mode, spread, total, box } = view
  const turn = useTurn({
    canTurn: (dir) => (dir === 1 ? spread < total - 1 : spread > 0),
    onCommit: (dir) => {
      view.goToSpread(spread + dir)
      if (reduced) setFadeKey((k) => (k ?? 0) + 1)
    },
    onCenterTap: chrome.toggle,
    getGeometry: () => {
      const r = stageNode.current?.querySelector("[data-book]")?.getBoundingClientRect()
      if (!r) return null
      const single = mode === "single"
      return { spineX: single ? r.left : r.left + r.width / 2, width: single ? r.width : r.width / 2, edge: 0.3, single }
    },
    reduced: !!reduced,
    disabled: playing || !view.ready,
  })

  const guard = (fn: () => void) => () => (playing ? skip() : fn())
  const openPanel = (tab: PanelTab) => setPanel({ open: true, tab })
  const toc = source.toc()
  const bookmarked = view.ready && isBookmarked(bookmarks.list, source, view.lead)
  const tocHere = view.ready ? currentTocEntry(toc, source, view.lead) : null
  const toggleBookmark = guard(() => bookmarks.toggle(source, view.lead, tocHere?.label || `Page ${view.lead + 1}`))

  useReaderKeys(
    {
      next: guard(() => turn.turn(1)),
      previous: guard(() => turn.turn(-1)),
      first: guard(() => view.goToSpread(0)),
      last: guard(() => view.goToSpread(total - 1)),
      contents: () => openPanel("contents"),
      search: () => openPanel("search"),
      bookmark: toggleBookmark,
      fullscreen: fullscreen.toggle,
      bigger: () => dispatch({ type: "fontSize", delta: 1 }),
      smaller: () => dispatch({ type: "fontSize", delta: -1 }),
      close: () => window.location.assign(backHref(book)),
    },
    !panel.open,
  )

  const bookmarkRows: BookmarkRow[] = bookmarks.list.map((b) => ({ id: b.id, label: b.label, anchor: b.anchor, page: view.ready ? source.pageOfAnchor(b.anchor) + 1 || null : null }))
  const go = (anchor: Parameters<typeof view.goToAnchor>[0]) => {
    view.goToAnchor(anchor)
    setPanel((p) => ({ ...p, open: false }))
  }
  const bookWidth = mode === "spread" ? box.width * 2 : box.width
  const read = view.pageCount > 1 ? view.lead / (view.pageCount - 1) : 0
  const ribbonOnLeft = mode === "spread" && view.lead % 2 === 1

  return (
    <ReaderFrame prefs={prefs} label={`Reading ${book.title}`} rootRef={rootRef} onPointerMove={chrome.show} onFocusCapture={chrome.show}>
      <div
        ref={(node) => {
          stageNode.current = node
          stageRef(node)
        }}
        className="absolute inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] bottom-[calc(3.25rem+env(safe-area-inset-bottom))] grid touch-pan-y place-items-center overflow-x-clip select-text"
        onPointerDownCapture={() => playing && skip()}
        {...turn.bind}
      >
        {view.ready ? (
          <div data-book className="relative" style={{ width: bookWidth, height: box.height }}>
            <BookView
              source={source}
              pageCount={view.pageCount}
              mode={mode}
              page={box}
              pad={view.pad}
              spread={spread}
              readFraction={read}
              query={search.highlight}
              turn={turn}
              cloth={cloth}
              coverBook={book}
              intro={intro}
              fadeKey={fadeKey}
            />
            {bookmarked && !playing && turn.state.phase === "idle" && (
              <div aria-hidden="true" className="rd-ribbon pointer-events-none absolute z-20 w-[22px]" style={{ top: -BOARD.top + 2, height: 64, left: ribbonOnLeft ? box.width * 0.84 : mode === "spread" ? box.width * 1.84 : box.width * 0.84 }} />
            )}
          </div>
        ) : (
          <LoadingBook book={book} caption="Setting the type…" />
        )}
        {view.ready && !view.status.settled && (
          <p className="pointer-events-none absolute bottom-1 text-[0.7rem] tracking-wide text-[var(--rd-muted)]" role="status">
            Laying out pages…
          </p>
        )}
      </div>

      <Toolbar
        visible={chrome.visible}
        title={book.title}
        subtitle={subtitleOf(book, file)}
        backHref={backHref(book)}
        bookmarked={bookmarked}
        onBookmark={toggleBookmark}
        onPanel={openPanel}
        fullscreen={fullscreen.active}
        onFullscreen={fullscreen.toggle}
        prefs={prefs}
        dispatch={dispatch}
        files={files}
        fileId={file.id}
        onFile={onFile}
        reflowable={source.kind !== "pdf"}
      />
      <ProgressBar visible={chrome.visible} page={Math.max(0, view.lead)} pageCount={view.pageCount} settled={view.status.settled} onSeek={view.goToPage} />
      <SidePanel
        open={panel.open}
        tab={panel.tab}
        onTab={(tab) => setPanel({ open: true, tab })}
        onOpenChange={(open) => setPanel((p) => ({ ...p, open }))}
        toc={toc}
        currentTocId={tocHere?.id ?? null}
        onGo={go}
        searchSupported={!!source.search}
        query={search.query}
        onQuery={search.setQuery}
        hits={search.hits}
        searching={search.searching}
        bookmarks={bookmarkRows}
        onRemoveBookmark={bookmarks.remove}
      />
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {view.ready ? `Page ${view.lead + 1} of ${view.pageCount}` : ""}
      </div>
    </ReaderFrame>
  )
}
