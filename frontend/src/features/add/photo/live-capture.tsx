"use client"

import { Camera, CameraOff, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { classifyCameraError } from "../scan/camera"
import { useScannerServices } from "../scan/scanner-services"
import { CameraError, type FrameSource } from "../scan/types"

interface LiveCaptureProps {
  onCapture: (photo: File) => void
  onClose: () => void
}

type State = { status: "starting" } | { status: "live" } | { status: "error"; message: string }

async function snapshot(source: FrameSource): Promise<Blob | null> {
  const still = await source.still?.()
  if (still) return still
  const frame = source.grab()
  if (!frame) return null
  const canvas = document.createElement("canvas")
  canvas.width = frame.width
  canvas.height = frame.height
  canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height), 0, 0)
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92))
}

/** Full-screen live camera with a cover-shaped framing guide. Opens on mount, releases on unmount. */
export function LiveCapture({ onCapture, onClose }: LiveCaptureProps) {
  const { camera } = useScannerServices()
  const [video, attachVideo] = useState<HTMLVideoElement | null>(null)
  const [state, setState] = useState<State>({ status: "starting" })
  const source = useRef<FrameSource | null>(null)
  const shutter = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!video) return
    let cancelled = false
    camera
      .open(video, { quality: "photo" })
      .then((opened) => {
        if (cancelled) return opened.stop()
        source.current = opened
        setState({ status: "live" })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: "error", message: (error instanceof CameraError ? error : classifyCameraError(error)).message })
      })
    return () => {
      cancelled = true
      source.current?.stop()
      source.current = null
    }
  }, [camera, video])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKey)
      document.body.style.overflow = previous
    }
  }, [onClose])

  useEffect(() => {
    if (state.status !== "starting") shutter.current?.focus()
  }, [state.status])

  const take = useCallback(async () => {
    if (!source.current || busy) return
    setBusy(true)
    const blob = await snapshot(source.current)
    setBusy(false)
    if (blob) onCapture(new File([blob], `cover-${Date.now()}.jpg`, { type: blob.type || "image/jpeg" }))
  }, [busy, onCapture])

  return (
    <div role="dialog" aria-modal="true" aria-label="Take a photo of the cover" className="fixed inset-0 z-[70] flex flex-col bg-black text-white" data-testid="live-capture">
      <div className="relative min-h-0 flex-1">
        <video ref={attachVideo} playsInline muted autoPlay aria-hidden="true" className={cn("absolute inset-0 size-full object-cover", state.status !== "live" && "invisible")} />
        {state.status === "live" && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center p-6" aria-hidden="true">
            <div className="aspect-[2/3] h-full max-h-[78%] max-w-full border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]" />
          </div>
        )}
        {state.status === "starting" && (
          <p role="status" className="absolute inset-0 grid place-items-center text-sm text-white/80">
            Starting the camera...
          </p>
        )}
        {state.status === "error" && (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center">
            <CameraOff className="size-10 text-brass" strokeWidth={1.25} aria-hidden="true" />
            <p className="max-w-sm text-sm text-white/85">{state.message}</p>
            <p className="max-w-sm text-xs text-white/60">Close this and use &ldquo;Take a photo&rdquo; or &ldquo;Choose a picture&rdquo; instead.</p>
          </div>
        )}
        <button type="button" onClick={onClose} aria-label="Close the camera" className="safe-pt absolute top-3 right-3 grid size-11 place-items-center bg-black/55 outline-none focus-visible:ring-2 focus-visible:ring-white">
          <X className="size-5" aria-hidden="true" />
        </button>
        {state.status === "live" && <p className="absolute inset-x-0 bottom-3 px-4 text-center text-xs text-white/80">Fit the front cover inside the frame. Keep the type upright and glare-free.</p>}
      </div>
      <div className="safe-pb flex items-center justify-center bg-black px-6 py-4">
        <Button ref={shutter} type="button" size="lg" variant="brass" className="min-h-14 min-w-44" disabled={state.status !== "live" || busy} onClick={() => void take()}>
          <Camera aria-hidden="true" /> {busy ? "Saving..." : "Take the photo"}
        </Button>
      </div>
    </div>
  )
}
