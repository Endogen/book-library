import type { BookSummary } from "@/lib/api/schemas"
import type { SelectionApi } from "../selection"

/**
 * The contract between the collection page and a view implementation.
 * A view receives already-filtered, already-sorted books and must:
 *  - call `onOpen(book)` when a book is activated (the page opens the preview),
 *  - respect `selection` (toggle on click while `selection.active`, shift for range),
 *  - render its own loading/empty-friendly markup using `loading` for skeletons.
 */
export interface CollectionViewProps {
  books: BookSummary[]
  onOpen: (book: BookSummary) => void
  selection: SelectionApi
  /** First page still loading (books may be empty). */
  loading?: boolean
}
