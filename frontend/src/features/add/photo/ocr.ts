import type { OcrLine } from "./guess"
import { withBase } from "@/lib/base-path"

export interface OcrProgress {
  phase: "loading" | "reading"
  /** 0..1, or null when the engine has nothing finer than "working". */
  fraction: number | null
}

export interface OcrRequest {
  image: Blob
  onProgress?: (progress: OcrProgress) => void
  signal?: AbortSignal
}

/** Reads text lines (with size and position) out of a picture. Swappable in tests. */
export interface OcrEngine {
  recognize(request: OcrRequest): Promise<OcrLine[]>
  /** Frees the worker (the model is large). Safe to call at any time. */
  dispose(): void
}

export class OcrCancelled extends Error {
  constructor() {
    super("Reading was cancelled.")
    this.name = "OcrCancelled"
  }
}

export const OCR_LANGUAGES = ["eng", "deu"] as const
const ASSET_BASE = withBase("/ocr")
const IDLE_MS = 90_000

type TesseractWorker = import("tesseract.js").Worker

/** Self-hosted engine and language files when `npm run prepare:ocr` ran, the tesseract.js CDN otherwise. */
async function assetOptions(): Promise<Record<string, string>> {
  try {
    const probe = await Promise.all([fetch(`${ASSET_BASE}/worker.min.js`, { method: "HEAD" }), fetch(`${ASSET_BASE}/lang/eng.traineddata.gz`, { method: "HEAD" })])
    if (!probe.every((r) => r.ok)) return {}
  } catch {
    return {}
  }
  return { workerPath: `${ASSET_BASE}/worker.min.js`, corePath: `${ASSET_BASE}/core`, langPath: `${ASSET_BASE}/lang` }
}

interface TesseractLine {
  text: string
  confidence: number
  bbox: { y0: number; y1: number }
}

export function linesOf(blocks: { paragraphs: { lines: TesseractLine[] }[] }[] | null | undefined): OcrLine[] {
  return (blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).map((l) => ({ text: l.text, confidence: l.confidence, height: l.bbox.y1 - l.bbox.y0, top: l.bbox.y0 }))
}

async function readWith(worker: TesseractWorker, image: Blob): Promise<OcrLine[]> {
  const result = await worker.recognize(image, {}, { blocks: true, text: true })
  return linesOf(result.data.blocks)
}

/**
 * Rejects with `OcrCancelled` the moment `signal` aborts (running `onAbort` first). A terminated tesseract worker never
 * answers its pending `recognize`, so the read itself cannot be relied on to settle. `release` detaches the listener.
 */
function cancellation(signal: AbortSignal, onAbort: () => void): { promise: Promise<never>; release: () => void } {
  let listener = () => undefined as void
  const promise = new Promise<never>((_, reject) => {
    listener = () => {
      onAbort()
      reject(new OcrCancelled())
    }
    signal.addEventListener("abort", listener, { once: true })
  })
  return { promise, release: () => signal.removeEventListener("abort", listener) }
}

/** tesseract.js in its own Web Worker: English and German, loaded lazily on first use, kept warm for a while. */
export function createTesseractEngine(): OcrEngine {
  let worker: Promise<TesseractWorker> | null = null
  let report: ((p: OcrProgress) => void) | undefined
  let idle: ReturnType<typeof setTimeout> | undefined

  const start = async (): Promise<TesseractWorker> => {
    const { createWorker, OEM } = await import("tesseract.js")
    const options = await assetOptions()
    return createWorker([...OCR_LANGUAGES], OEM.LSTM_ONLY, {
      ...options,
      logger: (m) => {
        const phase = m.status === "recognizing text" ? "reading" : "loading"
        report?.({ phase, fraction: typeof m.progress === "number" ? m.progress : null })
      },
    })
  }

  const drop = () => {
    clearTimeout(idle)
    const current = worker
    worker = null
    void current?.then((w) => w.terminate()).catch(() => undefined)
  }

  return {
    async recognize({ image, onProgress, signal = new AbortController().signal }) {
      if (signal.aborted) throw new OcrCancelled()
      clearTimeout(idle)
      report = onProgress
      worker ??= start()
      const cancelled = cancellation(signal, drop)
      const read = worker.then((w) => readWith(w, image))
      read.catch(() => undefined) // when the abort wins the race, a late failure of the terminated worker is not news
      try {
        return await Promise.race([read, cancelled.promise])
      } catch (error) {
        if (!signal.aborted) drop()
        throw signal.aborted ? new OcrCancelled() : error
      } finally {
        cancelled.release()
        report = undefined
        idle = setTimeout(drop, IDLE_MS)
      }
    },
    dispose: drop,
  }
}
