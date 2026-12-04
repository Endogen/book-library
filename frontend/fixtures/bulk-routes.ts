/**
 * Mock of the bulk routes: `GET /books/ids` (every id the list would page through), `POST /books/bulk/tags` and
 * `POST /books/bulk/delete`, with the backend's rules (`services/book_bulk.py`): one transaction, tags matched ignoring
 * case (a book keeps its own spelling), removals before additions, unknown ids reported as `missing`.
 */
import type { MockRequest, MockResponse } from "./mock-api.ts"

interface Tagged {
  id: string
  tags: string[]
}

interface BulkDeps<B extends Tagged> {
  json: (data: unknown, status?: number) => MockResponse
  fail: (status: number, code: string, message: string, details?: unknown) => MockResponse
  needAuth: (req: MockRequest) => MockResponse | null
  /** The books `GET /books` would return for this request, in its order, or the refusal it would answer. */
  matching: (req: MockRequest) => B[] | MockResponse
  books: () => B[]
  setBooks: (books: B[]) => void
}

const MAX_BULK_IDS = 10_000
const fold = (tag: string) => tag.toLocaleLowerCase()

function cleanTags(tags: unknown): string[] {
  const seen = new Map<string, string>()
  for (const raw of Array.isArray(tags) ? tags : []) {
    const tag = String(raw).trim()
    if (tag && !seen.has(fold(tag))) seen.set(fold(tag), tag)
  }
  return [...seen.values()]
}

export function editTagList(current: readonly string[], add: readonly string[], remove: readonly string[]): string[] {
  const gone = new Set(remove.map(fold))
  const kept = current.filter((tag) => !gone.has(fold(tag)))
  const have = new Set(kept.map(fold))
  return [...kept, ...add.filter((tag) => !have.has(fold(tag)))]
}

function readIds(body: unknown): string[] | null {
  const ids = (body as { ids?: unknown } | null)?.ids
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BULK_IDS) return null
  return [...new Set(ids.map(String))]
}

export function createBulkRoutes<B extends Tagged>(deps: BulkDeps<B>) {
  const { json, fail, needAuth } = deps
  const invalidIds = () => fail(422, "validation_error", `ids: give 1 to ${MAX_BULK_IDS} book ids`)

  const listIds = (req: MockRequest): MockResponse => {
    const found = deps.matching(req)
    if (!Array.isArray(found)) return found
    return json({ ids: found.map((b) => b.id), total: found.length })
  }

  const editTags = (req: MockRequest): MockResponse => {
    const ids = readIds(req.body)
    if (!ids) return invalidIds()
    const body = req.body as { add?: unknown; remove?: unknown }
    const add = cleanTags(body.add)
    const remove = cleanTags(body.remove)
    if (add.length + remove.length === 0) return fail(422, "validation_error", "give at least one tag in `add` or `remove`")
    const byId = new Map(deps.books().map((b) => [b.id, b]))
    let changed = 0
    for (const book of ids.flatMap((id) => byId.get(id) ?? [])) {
      const next = editTagList(book.tags, add, remove)
      if (next.length === book.tags.length && next.every((tag, i) => tag === book.tags[i])) continue
      Object.assign(book, { tags: next, updated_at: new Date().toISOString() })
      changed++
    }
    const missing = ids.filter((id) => !byId.has(id))
    return json({ changed, unchanged: ids.length - missing.length - changed, missing })
  }

  const deleteMany = (req: MockRequest): MockResponse => {
    const ids = readIds(req.body)
    if (!ids) return invalidIds()
    const wanted = new Set(ids)
    const before = deps.books()
    const known = new Set(before.map((b) => b.id))
    deps.setBooks(before.filter((b) => !wanted.has(b.id)))
    const missing = ids.filter((id) => !known.has(id))
    return json({ deleted: ids.length - missing.length, missing })
  }

  type Route = [method: string, pattern: RegExp, handler: (req: MockRequest) => MockResponse]
  const routes: Route[] = [
    ["GET", /^\/books\/ids$/, listIds],
    ["POST", /^\/books\/bulk\/tags$/, (req) => needAuth(req) ?? editTags(req)],
    ["POST", /^\/books\/bulk\/delete$/, (req) => needAuth(req) ?? deleteMany(req)],
  ]
  return { routes }
}
