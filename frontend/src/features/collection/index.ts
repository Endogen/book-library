/**
 * Public surface of the collection feature (the `/` page and its views). Everything outside `features/collection` imports from here.
 * The server render of `/` lives in `./server` (it fetches with the request in hand and must stay out of client bundles).
 */
export { CollectionStatic } from "./collection-static"
export { VIEWS, VIEW_LABELS, storeView, withView, type ViewMode } from "./view"
export { ViewSwitcher } from "./view-switcher"
