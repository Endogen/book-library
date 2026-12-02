"use client"

import { motion } from "motion/react"
import { useCallback, useState } from "react"
import { imageSrc, imageSrcSet } from "@/lib/book-visuals"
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
  /** Shared-element id for cover -> preview -> detail transitions. */
  layoutId?: string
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

function CoverImage({ id, title, alt, sizes, priority, onFail }: { id: string; title: string; alt: string; sizes: string; priority: boolean; onFail: () => void }) {
  const [loaded, setLoaded] = useState(false)
  // Cached images can finish before hydration attaches onLoad.
  const ref = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth > 0) setLoaded(true)
  }, [])
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- thumbnails come from the backend image route (?w=), not next/image */}
      <img src={imageSrc(id, 24)} alt="" aria-hidden="true" className="absolute inset-0 size-full scale-110 object-cover blur-md" />
      {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
      <img
        ref={ref}
        src={imageSrc(id, 360)}
        srcSet={imageSrcSet(id, WIDTHS)}
        sizes={sizes}
        alt={alt}
        title={title}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        draggable={false}
        onLoad={() => setLoaded(true)}
        onError={onFail}
        className={cn("absolute inset-0 size-full object-cover transition-opacity duration-300", loaded ? "opacity-100" : "opacity-0")}
      />
    </>
  )
}

const FRAME_CLASS = "relative aspect-[2/3] w-full select-none overflow-hidden bg-muted"

/** Shared-element wrapper only when a layoutId is requested. */
function Frame({ layoutId, className, children, ...aria }: { layoutId?: string; className: string; children: React.ReactNode; role?: string; "aria-label"?: string }) {
  if (layoutId)
    return (
      <motion.div layoutId={layoutId} className={className} {...aria}>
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
        <CoverImage id={coverId} title={book.title} alt={label} sizes={sizes} priority={priority} onFail={() => setFailed(true)} />
      ) : (
        <GeneratedCover book={book} />
      )}
      <Bindings />
    </Frame>
  )
}
