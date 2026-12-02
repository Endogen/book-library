"use client"

import { columnOrderingFeature, columnSizingFeature, columnVisibilityFeature, createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table"
import { useMemo } from "react"
import { BOOK_COLUMNS } from "@/lib/book-columns"
import type { BookSummary } from "@/lib/api/schemas"
import type { ColumnConfig } from "./column-config"
import { specFor } from "./columns"

const features = tableFeatures({ columnVisibilityFeature, columnOrderingFeature, columnSizingFeature })
const helper = createColumnHelper<typeof features, BookSummary>()

/** Every offered column is defined once; which are shown, in what order and how wide is table state. */
const COLUMNS = BOOK_COLUMNS.map((c) => {
  const spec = specFor(c.key)
  return helper.display({ id: c.key, header: c.label, size: spec.width, minSize: spec.min })
})

export interface ResizePreview {
  key: string
  width: number
}

/**
 * TanStack Table over the loaded books. The ledger's configuration (`ColumnConfig`) is the single
 * source of truth: it is mapped onto the table's controlled visibility, ordering and sizing state.
 * `preview` is the width of a column mid-drag, committed to the config on release.
 */
export function useListTable(books: BookSummary[], config: ColumnConfig, preview: ResizePreview | null) {
  const columnVisibility = useMemo(() => Object.fromEntries(BOOK_COLUMNS.map((c) => [c.key, config.columns.includes(c.key)])), [config.columns])
  const columnSizing = useMemo(() => (preview ? { ...config.widths, [preview.key]: preview.width } : config.widths), [config.widths, preview])
  return useTable({
    features,
    columns: COLUMNS,
    data: books,
    getRowId: (book) => book.id,
    state: { columnVisibility, columnOrder: config.columns, columnSizing },
  })
}
