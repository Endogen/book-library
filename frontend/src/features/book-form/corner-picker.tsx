"use client"

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { cn } from "@/lib/utils"
import { CORNER_NAMES, isConvex, type Point, type Quad } from "./perspective"

const STEP = 0.005
const BIG_STEP = 0.05
const ZOOM = 3
const LOUPE = 112

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

export function moveCorner(quad: Quad, index: number, to: Point): Quad {
  return quad.map((p, i) => (i === index ? { x: clamp01(to.x), y: clamp01(to.y) } : p)) as unknown as Quad
}

/** Where the arrow key `key` moves corner `index` (Shift: ten times as far); null for other keys. */
export function nudge(quad: Quad, index: number, key: string, big: boolean): Quad | null {
  const dir = ARROWS[key]
  if (!dir) return null
  const step = big ? BIG_STEP : STEP
  const p = quad[index]
  return moveCorner(quad, index, {
    x: p.x + dir.x * step,
    y: p.y + dir.y * step,
  })
}

const pathOf = (quad: Quad) => `M${quad.map((p) => `${p.x} ${p.y}`).join("L")}Z`

/** A magnified view of the photo under the corner being dragged: the finger hides exactly the spot that matters. */
function Loupe({ src, at, box }: { src: string; at: Point; box: { width: number; height: number } }) {
  const above = at.y * box.height > LOUPE + 24
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-10 rounded-full border-2 border-brass bg-no-repeat shadow-float"
      style={{
        width: LOUPE,
        height: LOUPE,
        left: at.x * box.width - LOUPE / 2,
        top: above ? at.y * box.height - LOUPE - 24 : at.y * box.height + 24,
        backgroundImage: `url(${src})`,
        backgroundSize: `${box.width * ZOOM}px ${box.height * ZOOM}px`,
        backgroundPosition: `${LOUPE / 2 - at.x * box.width * ZOOM}px ${LOUPE / 2 - at.y * box.height * ZOOM}px`,
      }}
    >
      <span className="absolute top-1/2 left-1/2 h-px w-5 -translate-x-1/2 bg-brass" />
      <span className="absolute top-1/2 left-1/2 h-5 w-px -translate-y-1/2 bg-brass" />
    </div>
  )
}

interface HandleProps {
  index: number
  point: Point
  active: boolean
  onPointerDown: (e: PointerEvent<HTMLButtonElement>, index: number) => void
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>, index: number) => void
}

function Handle({ index, point, active, onPointerDown, onKeyDown }: HandleProps) {
  return (
    <button
      type="button"
      aria-label={`${CORNER_NAMES[index]} corner`}
      aria-describedby="corner-hint"
      data-corner={index}
      onPointerDown={(e) => onPointerDown(e, index)}
      onKeyDown={(e) => onKeyDown(e, index)}
      className="group absolute flex size-11 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center outline-none"
      style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
    >
      <span
        className={cn(
          "size-5 rounded-full border-2 border-brass bg-background/70 shadow-paper transition-transform group-focus-visible:ring-2 group-focus-visible:ring-ring",
          active && "scale-125 bg-brass/40",
        )}
      />
    </button>
  )
}

interface CornerPickerProps {
  /** Object URL of the photo, upright as the browser shows it. */
  src: string
  quad: Quad
  onChange: (quad: Quad) => void
}

/** The photo with four handles to put on the cover's corners; outside the cover is dimmed. */
export function CornerPicker({ src, quad, onChange }: CornerPickerProps) {
  const frame = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<{
    index: number
    box: { width: number; height: number }
  } | null>(null)

  const pointAt = (e: PointerEvent): Point | null => {
    const box = frame.current?.getBoundingClientRect()
    if (!box || box.width === 0 || box.height === 0) return null
    return {
      x: (e.clientX - box.left) / box.width,
      y: (e.clientY - box.top) / box.height,
    }
  }
  const startDrag = (e: PointerEvent<HTMLButtonElement>, index: number) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const box = frame.current?.getBoundingClientRect()
    setDragging({
      index,
      box: { width: box?.width ?? 0, height: box?.height ?? 0 },
    })
  }
  const drag = (e: PointerEvent) => {
    const at = dragging ? pointAt(e) : null
    if (dragging && at) onChange(moveCorner(quad, dragging.index, at))
  }
  const key = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = nudge(quad, index, e.key, e.shiftKey)
    if (!next) return
    e.preventDefault()
    onChange(next)
  }

  return (
    <div className="space-y-2">
      <div className="flex justify-center bg-sunken p-3">
        <div
          ref={frame}
          className="relative inline-block touch-none select-none"
          onPointerMove={drag}
          onPointerUp={() => setDragging(null)}
          onPointerCancel={() => setDragging(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob of the photo being straightened */}
          <img src={src} alt="The photo to straighten" draggable={false} className="block max-h-[52dvh] max-w-full" />
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
            <path d={`M0 0H1V1H0Z${pathOf(quad)}`} fillRule="evenodd" className="fill-black/45" />
            <path
              d={pathOf(quad)}
              fill="none"
              vectorEffect="non-scaling-stroke"
              strokeWidth={2}
              className={isConvex(quad) ? "stroke-brass" : "stroke-destructive"}
            />
          </svg>
          {quad.map((point, index) => (
            <Handle key={CORNER_NAMES[index]} index={index} point={point} active={dragging?.index === index} onPointerDown={startDrag} onKeyDown={key} />
          ))}
          {dragging && <Loupe src={src} at={quad[dragging.index]} box={dragging.box} />}
        </div>
      </div>
      <p id="corner-hint" className={cn("text-sm", isConvex(quad) ? "text-muted-foreground" : "text-destructive")} role={isConvex(quad) ? undefined : "alert"}>
        {isConvex(quad)
          ? "Drag each handle onto a corner of the cover (arrow keys move a focused handle; Shift moves it further)."
          : "The corners cross: put each handle on its own corner, going round the cover."}
      </p>
    </div>
  )
}
