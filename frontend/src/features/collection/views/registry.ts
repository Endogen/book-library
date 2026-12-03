import type { ComponentType } from "react"
import type { ViewMode } from "@/lib/api/schemas/settings"
import { LibraryView } from "./library-view"
import { ListView } from "./list-view"
import { ShelfView } from "./shelf-view"
import type { CollectionViewProps } from "./types"

/**
 * THE view registry. The collection page renders `viewRegistry[view]` and nothing else
 * knows which component backs which view (every view takes the `CollectionViewProps` contract from ./types).
 */
export const viewRegistry: Record<ViewMode, ComponentType<CollectionViewProps>> = {
  list: ListView,
  shelf: ShelfView,
  library: LibraryView,
}
