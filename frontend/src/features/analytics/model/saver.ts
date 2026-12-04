/**
 * Debounced, serialised autosave. `schedule` records the latest value and saves it after `delay` ms of quiet; only one
 * save runs at a time and a value that arrives meanwhile is saved right after, so the server always ends on the last edit.
 */
export type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "error"

export interface SaveOptions {
  /** The page is going away (`pagehide`): the request must outlive it (`fetch(..., { keepalive: true })`). */
  keepalive: boolean
}

export class Saver<T> {
  private timer: ReturnType<typeof setTimeout> | null = null
  private pending: { value: T } | null = null
  private running: Promise<boolean> | null = null
  private status_: SaveStatus = "idle"

  constructor(
    private readonly save: (value: T, options: SaveOptions) => Promise<unknown>,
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

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  schedule(value: T): void {
    this.pending = { value }
    this.set("dirty")
    this.clearTimer()
    this.timer = setTimeout(() => void this.flush(), this.delay)
  }

  /**
   * Saves what is pending now (waits for a running save first). Resolves `true` once the server has the last value,
   * `false` when a save failed (the value stays pending and the status is `error`).
   */
  async flush(options: Partial<SaveOptions> = {}): Promise<boolean> {
    this.clearTimer()
    while (this.running) await this.running
    if (!this.pending) return true
    this.running = this.drain({ keepalive: options.keepalive ?? false }).finally(() => (this.running = null))
    return this.running
  }

  private async drain(options: SaveOptions): Promise<boolean> {
    while (this.pending) {
      const { value } = this.pending
      this.pending = null
      this.set("saving")
      try {
        await this.save(value, options)
      } catch {
        this.pending ??= { value }
        this.set("error")
        return false
      }
    }
    this.set("saved")
    return true
  }
}
