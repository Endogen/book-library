/**
 * Keyboard-wedge scanner support. USB/Bluetooth barcode scanners type the code as a very fast burst of
 * key presses ended by Enter. A person types digits at 100+ ms intervals, a scanner at < 30 ms: that gap
 * is how we tell them apart without stealing normal typing.
 */

export interface WedgeKey {
  key: string
  /** High-resolution timestamp in ms (KeyboardEvent.timeStamp). */
  at: number
}

export interface WedgeOptions {
  onScan: (code: string) => void
  /** Max gap between two keys of one burst. */
  maxGapMs?: number
  /** Shortest burst that counts as a scan (EAN-8 is 8). */
  minLength?: number
}

export interface WedgeDetector {
  /** Feed every keydown. Returns true when the key ended a scan and the caller should preventDefault. */
  handle(event: WedgeKey): boolean
  reset(): void
}

const isCodeChar = (key: string) => /^[0-9xX]$/.test(key)

export function createWedgeDetector({ onScan, maxGapMs = 40, minLength = 8 }: WedgeOptions): WedgeDetector {
  let buffer = ""
  let last = Number.NEGATIVE_INFINITY

  const reset = () => {
    buffer = ""
    last = Number.NEGATIVE_INFINITY
  }

  return {
    reset,
    handle({ key, at }) {
      const gap = at - last
      if (key === "Enter") {
        const code = buffer
        const fast = gap <= maxGapMs * 4
        reset()
        if (code.length >= minLength && fast) {
          onScan(code)
          return true
        }
        return false
      }
      if (!isCodeChar(key)) {
        // Modifiers (Shift while a scanner sends capitals) must not break a burst; anything else does.
        if (key.length > 1 && /^(Shift|Control|Alt|Meta|CapsLock)$/.test(key)) return false
        reset()
        return false
      }
      buffer = gap <= maxGapMs ? buffer + key : key
      last = at
      return false
    },
  }
}
