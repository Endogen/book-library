"use client"

import { createContext, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react"
import { createSelectionStore, type SelectionStore } from "./selection-store"

/** What views and the bulk bar see. Views never touch the store directly. */
export interface SelectionApi {
  /** Selection mode is on: clicking a book toggles it instead of opening it. */
  active: boolean
  selected: ReadonlySet<string>
  count: number
  isSelected: (id: string) => boolean
  /** `range: true` selects from the last toggled item to `id` (shift-click). */
  toggle: (id: string, opts?: { range?: boolean }) => void
  selectAll: () => void
  clear: () => void
  setActive: (active: boolean) => void
}

const StoreContext = createContext<SelectionStore | null>(null)

export function SelectionProvider({ children, store }: { children: ReactNode; store?: SelectionStore }) {
  const [owned] = useState(() => store ?? createSelectionStore())
  return <StoreContext.Provider value={owned}>{children}</StoreContext.Provider>
}

/** Raw store (for the page that owns the loaded list: it calls `setOrder`). */
export function useSelectionStore(): SelectionStore {
  const store = useContext(StoreContext)
  if (!store) throw new Error("useSelectionStore must be used inside <SelectionProvider>")
  return store
}

export function useSelection(): SelectionApi {
  const store = useSelectionStore()
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  return useMemo<SelectionApi>(
    () => ({
      active: state.active,
      selected: state.selected,
      count: state.selected.size,
      isSelected: (id) => state.selected.has(id),
      toggle: store.toggle,
      selectAll: store.selectAll,
      clear: store.clear,
      setActive: store.setActive,
    }),
    [state, store],
  )
}
