/** Public surface of the book-form feature (create/edit form, cover state, save). Everything outside `features/book-form` imports from here. */
export { BookForm } from "./book-form"
export { NO_COVER, fileCover, remoteCover, type CoverState } from "./cover"
export type { CoverChoice } from "./cover-field"
export { EditBook } from "./edit-book"
export { EMPTY_VALUES, type BookFormValues } from "./model"
export { createBookFromForm } from "./save"
