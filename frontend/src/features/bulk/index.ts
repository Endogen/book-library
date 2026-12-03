/** Public surface of the bulk-actions feature (selection, bulk tag/delete, export hand-off, bounded concurrency). Everything outside `features/bulk` imports from here. */
export { BULK_CONCURRENCY, abortError, mapLimit, raceAbort } from "./bulk-ops"
export { BulkDeleteDialog, BulkTagDialog } from "./bulk-dialogs"
export { EXPORT_HANDOFF_KEY, MAX_EXPORT_IDS, clearHandoff, mergeSelection, parseIdsParam, readHandoff, toSelectionItem, type SelectionItem } from "./export-selection"
export { useExportSelection } from "./use-bulk-actions"
