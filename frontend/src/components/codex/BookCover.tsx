"use client"

import { motion } from "motion/react"
import { useCallback, useEffect, useRef, useState } from "react"
import { imageSrc } from "@/lib/book-visuals"
import type { BookSummary } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"
import { GeneratedCover } from "./GeneratedCover"

export type CoverBookLike = Pick<BookSummary, "id" | "title" | "authors" | "cover_image_id" | "spine_color"> & {
  subtitle?: string | null
}

const WIDTHS = [160, 240, 360, 480, 720] as const
const DEFAULT_SIZES = "(max-width: 640px) 44vw, (max-width: 1280px) 22vw, 240px"

interface BookCoverProps {
  book: CoverBookLike
  className?: string
  sizes?: string
  /** Eager-load above-the-fold covers. */
  priority?: boolean
  /**
   * Shared-element id for cover -> preview -> detail transitions. It must be unique among the mounted covers: two covers
   * with one id make motion cross-fade them into each other and leave one at opacity 0. `null` keeps the cover animatable
   * (same DOM) without taking part until an id is given, so a card can claim the id when it is the one being opened.
   */
  layoutId?: string | null
  /** Use "" when the title is already announced next to the cover. */
  alt?: string
  elevation?: "none" | "paper" | "lifted"
}

const ELEVATION = {
  none: "",
  paper: "shadow-paper",
  lifted: "shadow-lifted",
} as const

/** Lit hardcover look: hinge groove on the left, page-edge highlight on the right. */
function Bindings() {
  return (
    <>
      <div className="pointer-events-none absolute inset-y-0 left-[3.5%] w-px bg-black/25 shadow-[1px_0_0_rgb(255_255_255/0.2)]" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-[2%] bg-[linear-gradient(270deg,rgb(255_255_255/0.22),transparent)]" />
      <div className="pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1px_rgb(0_0_0/0.18),inset_0_1px_0_rgb(255_255_255/0.22)]" />
    </>
  )
}

/** A failed image is retried this many times, with growing pauses, before the typographic cover takes over (a busy backend can drop a burst of thumbnails). */
const RETRY_DELAYS_MS = [900, 2400]

function withRetry(url: string, attempt: number): string {
  return attempt === 0 ? url : `${url}${url.includes("?") ? "&" : "?"}r=${attempt}`
}

function CoverImage({ id, title, alt, sizes, priority, onFail }: { id: string; title: string; alt: string; sizes: string; priority: boolean; onFail: () => void }) {
  const [loaded, setLoaded] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  const failed = useCallback(() => {
    if (attempt >= RETRY_DELAYS_MS.length) return onFail()
    timer.current = setTimeout(() => setAttempt(attempt + 1), RETRY_DELAYS_MS[attempt])
  }, [attempt, onFail])
  // A cached image can finish, and a broken one can fail, before hydration attaches onLoad/onError: read the state it is in.
  const ref = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img?.complete || !img.currentSrc) return
      if (img.naturalWidth > 0) setLoaded(true)
      else failed()
    },
    [failed],
  )
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- thumbnails come from the backend image route (?w=), not next/image */}
      <img src={imageSrc(id, 24)} alt="" aria-hidden="true" className="absolute inset-0 size-full scale-110 object-cover blur-md" />
      {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
      <img
        key={attempt}
        ref={ref}
        src={withRetry(imageSrc(id, 360), attempt)}
        srcSet={WIDTHS.map((w) => `${withRetry(imageSrc(id, w), attempt)} ${w}w`).join(", ")}
        sizes={sizes}
        alt={alt}
        title={title}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        draggable={false}
        onLoad={() => setLoaded(true)}
        onError={failed}
        className={cn("absolute inset-0 size-full object-cover transition-opacity duration-300", loaded ? "opacity-100" : "opacity-0")}
      />
    </>
  )
}

const FRAME_CLASS = "relative aspect-[2/3] w-full select-none overflow-hidden bg-muted"

/** Shared-element wrapper only when a layoutId is requested (`null`: ready to take one, none yet). */
function Frame({ layoutId, className, children, ...aria }: { layoutId?: string | null; className: string; children: React.ReactNode; role?: string; "aria-label"?: string }) {
  if (layoutId !== undefined)
    return (
      <motion.div layoutId={layoutId ?? undefined} className={className} {...aria}>
        {children}
      </motion.div>
    )
  return (
    <div className={className} {...aria}>
      {children}
    </div>
  )
}

export function BookCover({ book, className, sizes = DEFAULT_SIZES, priority = false, layoutId, alt, elevation = "paper" }: BookCoverProps) {
  const [failed, setFailed] = useState(false)
  const coverId = failed ? null : book.cover_image_id
  const label = alt ?? `Cover of ${book.title}`
  return (
    <Frame
      layoutId={layoutId}
      className={cn(FRAME_CLASS, ELEVATION[elevation], className)}
      role={coverId ? undefined : "img"}
      aria-label={coverId ? undefined : label}
    >
      {coverId ? (
        <CoverImage key={coverId} id={coverId} title={book.title} alt={label} sizes={sizes} priority={priority} onFail={() => setFailed(true)} />
      ) : (
        <GeneratedCover book={book} />
      )}
      <Bindings />
    </Frame>
  )
}
