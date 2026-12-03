"use client"

import { useQueryClient } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/lib/api/hooks"
import { offeredColumns } from "@/lib/book-columns"
import type { BookSummary } from "@/lib/api/schemas"
import { pluralize } from "@/lib/format"
import { ChoiceControl, OptionsBar, type Choice } from "../choice-control"
import { ColumnPicker } from "./ColumnPicker"
import { LIST_DENSITIES, type ColumnAction, type ColumnConfig, type ListDensity } from "./column-config"
import { exportVisibleColumns } from "./export-csv"
import { DENSITY_LABELS } from "./layout"

const DENSITY_OPTIONS: Choice<ListDensity>[] = LIST_DENSITIES.map((d) => ({ value: d, label: DENSITY_LABELS[d], title: `${DENSITY_LABELS[d]} rows` }))

interface ListToolbarProps {
  books: BookSummary[]
  config: ColumnConfig
  dispatch: (action: ColumnAction) => void
  locale: string
  cards: boolean
}

/** Column picker, row density (tables only) and CSV export of what is on screen. */
export function ListToolbar({ books, config, dispatch, locale, cards }: ListToolbarProps) {
  const client = useQueryClient()
  const { authenticated } = useAuth()
  const [exporting, setExporting] = useState(false)
  const onExport = async () => {
    setExporting(true)
    try {
      await exportVisibleColumns(books, config.columns, locale, client)
    } catch (error) {
      toast.error("Could not export the CSV", { description: error instanceof Error ? error.message : undefined })
    } finally {
      setExporting(false)
    }
  }
  return (
    <OptionsBar>
      <ColumnPicker columns={config.columns} offered={offeredColumns(authenticated)} dispatch={dispatch} cards={cards} />
      {!cards && <ChoiceControl value={config.density} onChange={(density) => dispatch({ type: "density", density })} options={DENSITY_OPTIONS} label="Rows" compact />}
      <Button variant="outline" size="sm" onClick={onExport} disabled={exporting || books.length === 0} aria-label={`Export ${pluralize(books.length, "loaded book")} as CSV`}>
        <Download aria-hidden="true" />
        {exporting ? "Exporting…" : "Export CSV"}
      </Button>
    </OptionsBar>
  )
}
