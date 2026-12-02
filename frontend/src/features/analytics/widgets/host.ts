import type { Widget } from "@/lib/api/schemas/analytics"
import type { MarkEvent } from "../charts/kit"
import type { CatalogIndex } from "../model/catalog-index"
import type { CrossFilter } from "../model/cross-filter"
import type { DrillScope } from "../model/drill"
import type { MarkTarget } from "../model/mark-target"
import type { QueryContext } from "../model/widget-query"

/** A click on a mark, resolved to the filter it stands for. */
export interface WidgetMarkEvent extends Omit<MarkEvent, "row"> {
  widget: Widget
  target: MarkTarget
  /** The books behind the mark (widget scope + mark rules + date range). */
  scope: DrillScope
}

export interface BookListRequest {
  title: string
  scope: DrillScope
}

/** Everything a widget needs from the page that hosts it (dashboard, explorer preview). */
export interface WidgetHost {
  ctx: QueryContext
  index: CatalogIndex
  cross: CrossFilter[]
  onMark?: (event: WidgetMarkEvent) => void
  /** Open the drill-down list of books behind a number. */
  onOpenBooks?: (request: BookListRequest) => void
  /** Show one widget full screen. */
  onFocus?: (widgetId: string) => void
}
