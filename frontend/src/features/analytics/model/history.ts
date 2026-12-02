/** Immutable undo/redo stack. Edits sharing a `coalesce` key (typing a title) collapse into one undo step. */
export class History<T> {
  readonly present: T
  private readonly past: readonly T[]
  private readonly future: readonly T[]
  private readonly key: string | null
  private readonly limit: number

  private constructor(present: T, past: readonly T[], future: readonly T[], key: string | null, limit: number) {
    this.present = present
    this.past = past
    this.future = future
    this.key = key
    this.limit = limit
  }

  static init<T>(value: T, limit = 100): History<T> {
    return new History(value, [], [], null, limit)
  }

  get canUndo(): boolean {
    return this.past.length > 0
  }

  get canRedo(): boolean {
    return this.future.length > 0
  }

  push(next: T, coalesce: string | null = null): History<T> {
    if (coalesce !== null && coalesce === this.key) return new History(next, this.past, [], coalesce, this.limit)
    const past = [...this.past, this.present].slice(-this.limit)
    return new History(next, past, [], coalesce, this.limit)
  }

  undo(): History<T> {
    if (!this.canUndo) return this
    return new History(this.past[this.past.length - 1], this.past.slice(0, -1), [this.present, ...this.future], null, this.limit)
  }

  redo(): History<T> {
    if (!this.canRedo) return this
    return new History(this.future[0], [...this.past, this.present], this.future.slice(1), null, this.limit)
  }

  /** Same stack with a different present value (e.g. the server's copy after a save), without a new step. */
  replacePresent(value: T): History<T> {
    return new History(value, this.past, this.future, this.key, this.limit)
  }
}
