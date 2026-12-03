import { readFileSync } from "node:fs"
import { join } from "node:path"

/** The sample documents (`fixtures/files`) for Node callers of the mock API: the standalone server and Playwright. */
export const readSampleFile = (name: string): Uint8Array => new Uint8Array(readFileSync(join(process.cwd(), "fixtures", "files", name)))
