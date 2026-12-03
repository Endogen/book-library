/**
 * Specs that need a full shelf or a long page run against a second app + mock (see `playwright.config.ts`) whose
 * library has 64 generated books (the fixtures first). Server-rendered pages cannot be faked from the browser, so a
 * page route would still leave the first render with the 12 fixture books.
 *
 *   test.use({ baseURL: bigLibraryURL() })
 */
export const BIG_LIBRARY_BOOKS = 64

export function bigLibraryURL(): string {
  return `http://localhost:${Number(process.env.E2E_WEB_PORT ?? 3200) + 1}`
}
