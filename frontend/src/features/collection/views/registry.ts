import type { ComponentType } from "react"
import type { ViewMode } from "@/lib/api/schemas/settings"
import { LibraryView } from "./library-view"
import { ListView } from "./list-view"
import { ShelfView } from "./shelf-view"
import type { CollectionViewProps } from "./types"

/**
 * THE view registry. The collection page renders `viewRegistry[view]` and nothing else
 * knows which component backs which view. To ship a real implementation, replace the
 * import + entry below (keep the `CollectionViewProps` contract from ./types).
 *
 *   list    -> ./list-view.tsx    (placeholder ledger table)
 *   shelf   -> ./shelf-view.tsx   (placeholder flat planks)
 *   library -> ./library-view.tsx (placeholder cover grid)
 */
export const viewRegistry: Record<ViewMode, ComponentType<CollectionViewProps>> = {
  list: ListView,
  shelf: ShelfView,
  library: LibraryView,
}

export type { CollectionViewProps } from "./types"
