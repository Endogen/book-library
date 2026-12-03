"use client"

import { Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ExportOutcome } from "@/features/data"
import { useAuth } from "@/lib/api/hooks"
import { offeredColumns } from "@/lib/book-columns"
import type { BookSummary } from "@/lib/api/schemas"
import { pluralize } from "@/lib/format"
import { ChoiceControl, OptionsBar, type Choice } from "../choice-control"
import { ColumnPicker } from "./ColumnPicker"
import { LIST_DENSITIES, type ColumnAction, type ColumnConfig, type ListDensity } from "./column-config"
import { DENSITY_LABELS } from "./layout"
import { useCsvExport } from "./use-csv-export"

/** A CSV run never reaches the "saved" card (the browser saves the file), so there is nothing to reset. */
const NOTHING = () => undefined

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
  const { authenticated } = useAuth()
  const { run, start, cancel } = useCsvExport()
  const running = run.status === "running"
  return (
    <>
      <OptionsBar>
        <ColumnPicker columns={config.columns} offered={offeredColumns(authenticated)} dispatch={dispatch} cards={cards} />
        {!cards && <ChoiceControl value={config.density} onChange={(density) => dispatch({ type: "density", density })} options={DENSITY_OPTIONS} label="Rows" compact />}
        <Button variant="outline" size="sm" onClick={() => start(books, config.columns, locale)} disabled={running || books.length === 0} aria-label={`Export ${pluralize(books.length, "loaded book")} as CSV`}>
          <Download aria-hidden="true" />
          {running ? "Exporting…" : "Export CSV"}
        </Button>
      </OptionsBar>
      {run.status !== "idle" && (
        <div className="-mt-2 mb-5">
          <ExportOutcome run={run} onCancel={cancel} onReset={NOTHING} noun="CSV export" unit="book" />
        </div>
      )}
    </>
  )
}
