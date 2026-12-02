import type { BarcodeDecoder, FrameSource } from "./types"

export interface ScanLoopOptions {
  source: FrameSource
  decoder: BarcodeDecoder
  /** Called with a code the `accept` step approved. */
  onCode: (code: string) => void
  /** Called for every raw decode that `accept` rejected (bad checksum, EAN-8 ...), at most once per value per cooldown. */
  onRejected?: (raw: string) => void
  /** Normalise + validate a raw decode; null rejects it. Defaults to accept-all. */
  accept?: (raw: string) => string | null
  /** Delay between decode attempts. */
  intervalMs?: number
  /** A code that stays in view is reported once; it may fire again after it was gone this long. */
  cooldownMs?: number
  now?: () => number
}

export interface ScanLoop {
  stop(): void
}

/**
 * The decode loop, free of React and of the camera: it pulls frames from a `FrameSource`, asks the decoder,
 * and reports each distinct code once. A barcode held in front of the camera does not fire repeatedly.
 */
export function startScanLoop(options: ScanLoopOptions): ScanLoop {
  const { source, decoder, onCode, onRejected, accept = (raw) => raw, intervalMs = 120, cooldownMs = 2500, now = Date.now } = options
  const seen = new Map<string, number>()
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const fresh = (key: string): boolean => {
    const last = seen.get(key)
    seen.set(key, now())
    return last === undefined || now() - last > cooldownMs
  }

  const step = () => {
    const frame = source.grab()
    const raw = frame ? decoder.decode(frame) : null
    if (raw) {
      const code = accept(raw)
      if (code === null) {
        if (fresh(`raw:${raw}`)) onRejected?.(raw)
      } else if (fresh(code)) onCode(code)
    }
  }

  const tick = () => {
    if (stopped) return
    try {
      step()
    } finally {
      if (!stopped) timer = setTimeout(tick, intervalMs)
    }
  }
  timer = setTimeout(tick, 0)
  return {
    stop() {
      stopped = true
      if (timer !== undefined) clearTimeout(timer)
    },
  }
}
