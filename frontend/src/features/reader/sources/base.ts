/** Shared plumbing of every document source: a tiny external store for useSyncExternalStore. */
export abstract class SourceBase {
  private version = 0
  private readonly listeners = new Set<() => void>()
  protected disposed = false

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  getVersion = (): number => this.version

  protected emit(): void {
    if (this.disposed) return
    this.version++
    this.listeners.forEach((l) => l())
  }

  dispose(): void {
    this.disposed = true
    this.listeners.clear()
  }
}

/** Lets the browser breathe between slices of background work. */
export function nextTask(): Promise<void> {
  const g = globalThis as { scheduler?: { yield?: () => Promise<void> } }
  if (g.scheduler?.yield) return g.scheduler.yield()
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/** Resolves once the browser painted a frame (used to let fonts start loading before measuring). */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}
