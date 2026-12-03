/** One state-changing API call, as the mock saw it. */
export interface LoggedCall {
  method: string
  pathname: string
  search: string
  body: unknown
}

const KEY = "codex.demo.calls"

/**
 * What a visitor has changed in this tab: every successful write (sign-in, edit, add, delete...) in order. A plain
 * page navigation (the Edit and Read links are ordinary links) restarts the in-memory mock, which replays the log to
 * get back to where the visitor was. Per tab (`sessionStorage`), so a new tab starts from the untouched library.
 */
export function createReplayLog(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">) {
  const read = (): LoggedCall[] => {
    try {
      const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? "[]")
      return Array.isArray(parsed) ? (parsed as LoggedCall[]) : []
    } catch {
      return []
    }
  }
  return {
    calls: read,
    record(call: LoggedCall) {
      try {
        storage.setItem(KEY, JSON.stringify([...read(), call]))
      } catch {
        // Storage full or blocked: the demo keeps working, it just forgets on the next navigation.
      }
    },
    clear() {
      try {
        storage.removeItem(KEY)
      } catch {
        // nothing to clear
      }
    },
  }
}

/** Reads and writes are told apart by method alone: that is all the API contract promises. */
export const isWrite = (method: string): boolean => !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())
