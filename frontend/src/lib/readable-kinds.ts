/** The file kinds the online reader can open. Shared by the book page (which offers "Read") and the reader (which picks a file). */
export const READABLE_KINDS = ["epub", "pdf", "txt", "md"] as const
export const isReadableKind = (kind: string): boolean => (READABLE_KINDS as readonly string[]).includes(kind)
