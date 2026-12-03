"use client"

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react"
import { focusAt } from "./camera"
import { scanFeedback } from "./feedback"
import { startScanLoop } from "./scan-loop"
import { useScannerServices } from "./scanner-services"
import { CameraError, type BarcodeDecoder, type FrameSource } from "./types"
import type { LiveFrameSource } from "./camera"

export type ScannerStatus = "idle" | "starting" | "live" | "error"

export interface UseScannerOptions {
  /** The decode loop runs only while active. The camera stays warm for `warmMs` after that. */
  active: boolean
  /** Normalise + validate a raw decode (return null to reject). */
  accept: (raw: string) => string | null
  onCode: (code: string) => void
  onRejected?: (raw: string) => void
  warmMs?: number
}

export interface ScannerState {
  status: ScannerStatus
  error: CameraError | null
  /** Callback ref for the preview <video>. */
  attachVideo: (element: HTMLVideoElement | null) => void
  torch: { supported: boolean; on: boolean; toggle: () => void }
  /** Last tap-to-focus point in element-relative percent, for the focus ring animation. */
  focusPoint: { x: number; y: number; key: number } | null
  onPreviewPointerDown: (event: PointerEvent<HTMLElement>) => void
  retry: () => void
}

interface Held {
  source: FrameSource
  decoder: BarcodeDecoder
}

/**
 * Camera + decoder lifecycle for the scanner. The camera is opened when the scanner becomes active, kept warm
 * (so "add another" is instant) and released after `warmMs` of inactivity or on unmount.
 */
export function useScanner({ active, accept, onCode, onRejected, warmMs = 45_000 }: UseScannerOptions): ScannerState {
  const services = useScannerServices()
  const [video, attachVideo] = useState<HTMLVideoElement | null>(null)
  const [status, setStatus] = useState<ScannerStatus>("idle")
  const [error, setError] = useState<CameraError | null>(null)
  const [held, setHeld] = useState<Held | null>(null)
  const [torchOn, setTorchOn] = useState(false)
  const [focusPoint, setFocusPoint] = useState<ScannerState["focusPoint"]>(null)
  const [attempt, setAttempt] = useState(0)
  const callbacks = useRef({ accept, onCode, onRejected })
  useEffect(() => {
    callbacks.current = { accept, onCode, onRejected }
  })

  // Open the camera (and the decoder) when the scanner becomes active; keep it while warm.
  useEffect(() => {
    if (!active || held || !video) return
    let cancelled = false
    const open = async () => {
      setStatus("starting")
      setError(null)
      // Settled, not Promise.all: a decoder that fails to load must not strand a camera that did open.
      const [camera, decoder] = await Promise.allSettled([services.camera.open(video), services.createDecoder()])
      if (camera.status === "fulfilled" && (cancelled || decoder.status === "rejected")) camera.value.stop()
      if (cancelled) return
      if (camera.status === "fulfilled" && decoder.status === "fulfilled") {
        setHeld({ source: camera.value, decoder: decoder.value })
        setStatus("live")
        return
      }
      const reason = camera.status === "rejected" ? camera.reason : decoder.status === "rejected" ? decoder.reason : null
      setError(reason instanceof CameraError ? reason : new CameraError("unknown", "The camera could not be started."))
      setStatus("error")
    }
    void open()
    return () => {
      cancelled = true
    }
  }, [active, held, services, attempt, video])

  // Decode while active.
  useEffect(() => {
    if (!active || !held) return
    const loop = startScanLoop({
      source: held.source,
      decoder: held.decoder,
      accept: (raw) => callbacks.current.accept(raw),
      onCode: (code) => {
        scanFeedback()
        callbacks.current.onCode(code)
      },
      onRejected: (raw) => callbacks.current.onRejected?.(raw),
    })
    return () => loop.stop()
  }, [active, held])

  // Release the camera after the warm window, and on unmount.
  useEffect(() => {
    if (!held || active) return
    const timer = setTimeout(() => {
      held.source.stop()
      setHeld(null)
      setStatus("idle")
      setTorchOn(false)
    }, warmMs)
    return () => clearTimeout(timer)
  }, [held, active, warmMs])
  useEffect(() => {
    return () => held?.source.stop()
  }, [held])

  const toggleTorch = useCallback(() => {
    const torch = held?.source.torch
    if (!torch?.supported) return
    const next = !torchOn
    torch.set(next).then(
      () => setTorchOn(next),
      () => setTorchOn(false),
    )
  }, [held, torchOn])

  const onPreviewPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const rect = event.currentTarget.getBoundingClientRect()
      const x = (event.clientX - rect.left) / rect.width
      const y = (event.clientY - rect.top) / rect.height
      setFocusPoint({ x: x * 100, y: y * 100, key: Date.now() })
      void focusAt((held?.source as LiveFrameSource | undefined)?.track, x, y)
    },
    [held],
  )

  return {
    status,
    error,
    attachVideo,
    torch: { supported: !!held?.source.torch?.supported, on: torchOn, toggle: toggleTorch },
    focusPoint,
    onPreviewPointerDown,
    retry: () => setAttempt((n) => n + 1),
  }
}
