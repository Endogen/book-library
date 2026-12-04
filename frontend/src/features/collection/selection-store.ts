export interface SelectionState {
  /** Selection mode: checkboxes visible, clicks select instead of open. */
  active: boolean
  selected: ReadonlySet<string>
  /** Last single-toggled id; range selection extends from here. */
  anchor: string | null
  /** Ids currently loaded, in display order. */
  order: readonly string[]
  /** Which result the selection belongs to (the collection's filter signature). */
  scope: string
  /** The whole result chosen by "select all" (books not loaded yet included), or null. Loading more never prunes these. */
  matching: ReadonlySet<string> | null
}

export interface SelectionStore {
  getState: () => SelectionState
  subscribe: (listener: () => void) => () => void
  setOrder: (ids: readonly string[]) => void
  setActive: (active: boolean) => void
  toggle: (id: string, opts?: { range?: boolean }) => void
  /** Selects the loaded books. */
  selectAll: () => void
  /** Selects every id of a whole result (from `GET /books/ids`); ignored when `scope` is no longer the current one. */
  selectMatching: (ids: readonly string[], scope: string) => void
  /** A new result (filters changed): what select-all chose for the old one no longer counts. */
  setScope: (scope: string) => void
  clear: () => void
}

const initial: SelectionState = { active: false, selected: new Set(), anchor: null, order: [], scope: "", matching: null }

/** Back to nothing selected; the loaded order and the scope stay. */
const reset = (state: SelectionState): SelectionState => ({ ...initial, order: state.order, scope: state.scope })

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

function rangeBetween(order: readonly string[], from: string, to: string): string[] {
  const i = order.indexOf(from)
  const j = order.indexOf(to)
  if (i < 0 || j < 0) return [to]
  return order.slice(Math.min(i, j), Math.max(i, j) + 1)
}

/** Keeps the selected ids that are still loaded or part of the chosen whole result. */
function pruned(state: SelectionState, order: readonly string[], matching: ReadonlySet<string> | null): SelectionState {
  const loaded = new Set(order)
  const known = (id: string) => loaded.has(id) || !!matching?.has(id)
  const selected = new Set([...state.selected].filter(known))
  const kept = selected.size === state.selected.size ? state.selected : selected
  return { ...state, order, matching, selected: kept, anchor: state.anchor && known(state.anchor) ? state.anchor : null }
}

function toggled(state: SelectionState, id: string, range: boolean): SelectionState {
  const selected = new Set(state.selected)
  if (range && state.anchor && state.anchor !== id) {
    for (const rid of rangeBetween(state.order, state.anchor, id)) selected.add(rid)
    return { ...state, active: true, selected, anchor: id }
  }
  if (selected.has(id)) selected.delete(id)
  else selected.add(id)
  return { ...state, active: true, selected, anchor: id }
}

/** Framework-free store (subscribe/getState) so it works with useSyncExternalStore and is trivially testable. */
export function createSelectionStore(): SelectionStore {
  let state = initial
  const listeners = new Set<() => void>()
  const set = (next: SelectionState) => {
    if (next === state) return
    state = next
    listeners.forEach((l) => l())
  }
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setOrder(ids) {
      if (!sameOrder(state.order, ids)) set(pruned(state, ids, state.matching))
    },
    setScope(scope) {
      if (scope !== state.scope) set({ ...pruned(state, state.order, null), scope })
    },
    setActive(active) {
      if (active === state.active) return
      set(active ? { ...state, active } : reset(state))
    },
    toggle: (id, opts) => set(toggled(state, id, opts?.range ?? false)),
    selectAll: () => set({ ...state, active: true, selected: new Set(state.order), anchor: null }),
    selectMatching(ids, scope) {
      if (scope !== state.scope) return
      set({ ...state, active: true, selected: new Set(ids), matching: new Set(ids), anchor: null })
    },
    clear: () => set(reset(state)),
  }
}
