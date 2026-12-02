"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { guessCover, type CoverGuess } from "./guess"
import { OcrCancelled, type OcrProgress } from "./ocr"
import { useOcrEngine } from "./ocr-services"
import { prepareForOcr } from "./prep"

export type OcrState =
  | { status: "idle" }
  | { status: "running"; progress: OcrProgress }
  | { status: "done"; guess: CoverGuess }
  | { status: "error"; message: string }

const IDLE: OcrState = { status: "idle" }

export interface OcrRun {
  state: OcrState
  run: (photo: Blob) => Promise<void>
  cancel: () => void
  reset: () => void
}

/** One OCR run at a time: prepare the picture, read it in the worker, guess title and author. */
export function useOcr(): OcrRun {
  const engine = useOcrEngine()
  const [state, setState] = useState<OcrState>(IDLE)
  const controller = useRef<AbortController | null>(null)

  const cancel = useCallback(() => {
    controller.current?.abort()
    controller.current = null
    setState(IDLE)
  }, [])

  const run = useCallback(
    async (photo: Blob) => {
      controller.current?.abort()
      const own = new AbortController()
      controller.current = own
      setState({ status: "running", progress: { phase: "loading", fraction: null } })
      try {
        const image = await prepareForOcr(photo)
        const lines = await engine.recognize({
          image,
          signal: own.signal,
          onProgress: (progress) => setState((s) => (s.status === "running" ? { status: "running", progress } : s)),
        })
        if (own.signal.aborted) return
        setState({ status: "done", guess: guessCover(lines) })
      } catch (error) {
        if (error instanceof OcrCancelled || own.signal.aborted) return
        setState({ status: "error", message: error instanceof Error ? error.message : "The picture could not be read." })
      }
    },
    [engine],
  )

  useEffect(() => () => controller.current?.abort(), [])

  return { state, run, cancel, reset: cancel }
}
