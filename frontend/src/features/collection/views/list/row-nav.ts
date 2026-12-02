export const ROW_NAV_KEYS: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"])

/**
 * Which row a navigation key moves to. `page` is how many rows fit on screen. Returns the same
 * index when the key would run past either end, so callers can tell nothing moved.
 */
export function nextRow(key: string, from: number, count: number, page: number): number {
  if (count <= 0) return -1
  const last = count - 1
  const step = Math.max(1, page - 1)
  const target: Record<string, number> = {
    ArrowUp: from - 1,
    ArrowDown: from + 1,
    PageUp: from - step,
    PageDown: from + step,
    Home: 0,
    End: last,
  }
  return Math.min(last, Math.max(0, target[key] ?? from))
}

export type RowKeyAction = "select-all" | "move" | "toggle" | "open" | null

/** What a key does on a focused row. Enter and Space only act when the row itself (not a button inside it) has focus. */
export function rowKeyAction(e: { key: string; ctrlKey: boolean; metaKey: boolean }, onRow: boolean): RowKeyAction {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") return "select-all"
  if (ROW_NAV_KEYS.has(e.key)) return "move"
  if (!onRow) return null
  if (e.key === " ") return "toggle"
  return e.key === "Enter" ? "open" : null
}
