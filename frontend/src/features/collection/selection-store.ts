export interface SelectionState {
  /** Selection mode: checkboxes visible, clicks select instead of open. */
  active: boolean
  selected: ReadonlySet<string>
  /** Last single-toggled id; range selection extends from here. */
  anchor: string | null
  /** Ids currently loaded, in display order. */
  order: readonly string[]
}

export interface SelectionStore {
  getState: () => SelectionState
  subscribe: (listener: () => void) => () => void
  setOrder: (ids: readonly string[]) => void
  setActive: (active: boolean) => void
  toggle: (id: string, opts?: { range?: boolean }) => void
  selectAll: () => void
  clear: () => void
}

const initial: SelectionState = { active: false, selected: new Set(), anchor: null, order: [] }

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

function rangeBetween(order: readonly string[], from: string, to: string): string[] {
  const i = order.indexOf(from)
  const j = order.indexOf(to)
  if (i < 0 || j < 0) return [to]
  return order.slice(Math.min(i, j), Math.max(i, j) + 1)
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
      if (sameOrder(state.order, ids)) return
      const known = new Set(ids)
      const selected = new Set([...state.selected].filter((id) => known.has(id)))
      const kept = selected.size === state.selected.size ? state.selected : selected
      set({ ...state, order: ids, selected: kept, anchor: state.anchor && known.has(state.anchor) ? state.anchor : null })
    },
    setActive(active) {
      if (active === state.active) return
      set(active ? { ...state, active } : { ...initial, order: state.order })
    },
    toggle: (id, opts) => set(toggled(state, id, opts?.range ?? false)),
    selectAll: () => set({ ...state, active: true, selected: new Set(state.order), anchor: null }),
    clear: () => set({ ...initial, order: state.order }),
  }
}
