import type { DocumentSource } from "./types"
export const PdfSource = { open: async (_url: string): Promise<DocumentSource> => { throw new Error("todo") } }
