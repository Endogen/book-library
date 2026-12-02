import type { DocumentSource } from "./types"
export const EpubSource = { open: async (_url: string): Promise<DocumentSource> => { throw new Error("todo") } }
