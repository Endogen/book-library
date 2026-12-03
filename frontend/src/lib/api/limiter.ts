/** Runs async tasks with at most `max` in flight; the rest wait in FIFO order. Aborted waiters never start. */
export class Limiter {
  private active = 0
  private readonly waiting: (() => void)[] = []
  private readonly max: number

  constructor(max: number) {
    this.max = max
  }

  async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await this.acquire(signal)
    try {
      return await task()
    } finally {
      this.release()
    }
  }

  private acquire(signal?: AbortSignal): Promise<void> {
    // An already-aborted signal never fires `abort` again: refuse here instead of queueing or starting the task.
    if (signal?.aborted) return Promise.reject(signal.reason ?? new DOMException("Aborted", "AbortError"))
    if (this.active < this.max) {
      this.active++
      return Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      const start = () => {
        signal?.removeEventListener("abort", onAbort)
        this.active++
        resolve()
      }
      const onAbort = () => {
        const i = this.waiting.indexOf(start)
        if (i >= 0) this.waiting.splice(i, 1)
        reject(signal?.reason ?? new DOMException("Aborted", "AbortError"))
      }
      signal?.addEventListener("abort", onAbort, { once: true })
      this.waiting.push(start)
    })
  }

  private release() {
    this.active--
    this.waiting.shift()?.()
  }
}
