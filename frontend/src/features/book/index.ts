/**
 * Public surface of the book feature (detail page, preview, modal route). Everything outside `features/book` imports from here.
 * `generateMetadata` support is server-only and lives in `./server` (it pulls in the demo dataset, which no client bundle should carry).
 */
export { BookDetail } from "./book-detail"
export { BookModalRoute } from "./book-modal-route"
export { BookPreview, PreviewModal } from "./book-preview"
export { PREVIEW_PARAM } from "./use-preview-nav"
