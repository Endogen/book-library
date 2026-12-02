/**
 * Debounced, serialised autosave. `schedule` records the latest value and saves it after `delay` ms of quiet; only one
 * save runs at a time and a value that arrives meanwhile is saved right after, so the server always ends on the last edit.
 */
export type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "error"

export class Saver<T> {
  private timer: ReturnType<typeof setTimeout> | null = null
  private pending: { value: T } | null = null
  private running: Promise<void> | null = null
  private status_: SaveStatus = "idle"

  constructor(
    private readonly save: (value: T) => Promise<unknown>,
    private readonly onStatus: (status: SaveStatus) => void,
    private readonly delay = 700,
  ) {}

  get status(): SaveStatus {
    return this.status_
  }

  private set(status: SaveStatus) {
    if (status === this.status_) return
    this.status_ = status
    this.onStatus(status)
  }

  schedule(value: T): void {
    this.pending = { value }
    this.set("dirty")
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), this.delay)
  }

  /** Saves what is pending now (waits for a running save first). Resolves when the server has the last value or a save failed. */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.running) {
      await this.running
      if (!this.pending) return
    }
    if (!this.pending) return
    this.running = this.drain().finally(() => (this.running = null))
    await this.running
  }

  private async drain(): Promise<void> {
    while (this.pending) {
      const { value } = this.pending
      this.pending = null
      this.set("saving")
      try {
        await this.save(value)
      } catch {
        this.pending ??= { value }
        this.set("error")
        return
      }
    }
    this.set("saved")
  }

  /** Cancels a scheduled save (the caller flushes first if it wants the edit kept). */
  dispose(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }
}
