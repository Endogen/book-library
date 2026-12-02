const BEEP_KEY = "codex.scan.beep"

export function beepEnabled(): boolean {
  try {
    return window.localStorage.getItem(BEEP_KEY) === "1"
  } catch {
    return false
  }
}

export function setBeepEnabled(on: boolean): void {
  try {
    window.localStorage.setItem(BEEP_KEY, on ? "1" : "0")
  } catch {
    // Private mode: the preference just does not persist.
  }
}

function beep(): void {
  const Ctx = window.AudioContext
  if (!Ctx) return
  const ctx = new Ctx()
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = "square"
  osc.frequency.value = 1040
  gain.gain.value = 0.04
  osc.connect(gain).connect(ctx.destination)
  osc.start()
  osc.stop(ctx.currentTime + 0.09)
  osc.onended = () => void ctx.close()
}

/** Haptic tick (where supported) and the optional beep for a successful scan. */
export function scanFeedback(): void {
  try {
    navigator.vibrate?.(45)
    if (beepEnabled()) beep()
  } catch {
    // Feedback is a nicety; never let it break a scan.
  }
}
