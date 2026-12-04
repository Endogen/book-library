/**
 * The mock's reading of `POST /import/csv` uploads: delimiter detection, quoted cells, header aliases and the Goodreads
 * quirks of the backend (`exporting/sources/`, docs/EXPORT_FORMAT.md "CSV import"), cut down to the fields the UI
 * shows. Unknown columns are ignored; cells that do not parse are dropped with a warning, like the backend does.
 */
import type { Book } from "../src/lib/api/schemas"
import { checkBarcode } from "../src/lib/isbn.ts"

/** Byte for byte what `GET /import/csv/template` sends (`csv_source.TEMPLATE_HEADER` / `TEMPLATE_ROW`). */
export const CSV_TEMPLATE =
  "title,authors,isbn,publisher,year,pages,rating,tags,categories,read_status,date_started,date_read,language,series,series_index,binding,notes\n" +
  '"The Hobbit","J.R.R. Tolkien",9780261102217,"Allen & Unwin",1937,310,4.5,"fantasy, classic","Fiction",read,2020-01-02,2020-02-03,en,"The Lord of the Rings",0,paperback,' +
  '"Separate multiple authors with ; and tags with ,"\n'

export type CsvSource = "auto" | "goodreads" | "generic"
export const CSV_SOURCES: readonly CsvSource[] = ["auto", "goodreads", "generic"]

export type CsvLine = { line: number; fields: Partial<Book>; warnings: string[] } | { line: number; error: string }

/** A 422 `invalid_csv` (or, for a bad `mapping`, `validation_error`). */
export class CsvProblem extends Error {
  // A plain field, not a parameter property: Node runs these fixtures with type stripping only (`npm run mock`).
  readonly code: string

  constructor(message: string, code = "invalid_csv") {
    super(message)
    this.code = code
  }
}

const ALIASES: Record<string, string[]> = {
  title: ["title", "book title", "name", "titel"],
  subtitle: ["subtitle", "untertitel"],
  authors: ["author", "authors", "author(s)", "additional authors", "writer", "autor", "autoren"],
  isbn: ["isbn13", "isbn 13", "ean", "ean13", "barcode", "isbn", "isbn10", "isbn 10"],
  publisher: ["publisher", "verlag"],
  published_date: ["year", "year published", "original publication year", "publication year", "published", "publication date", "published date", "date published", "release year", "jahr", "erscheinungsjahr"],
  page_count: ["pages", "page count", "number of pages", "page", "seiten"],
  rating: ["rating", "my rating", "stars", "bewertung"],
  tags: ["tags", "shelves", "bookshelves", "keywords", "labels", "schlagworte"],
  categories: ["category", "categories", "genre", "genres", "subject", "subjects", "kategorie"],
  read_status: ["status", "read status", "reading status", "shelf", "exclusive shelf"],
  started_date: ["started", "date started", "start date", "started reading", "begonnen am"],
  read_date: ["finished", "date finished", "date read", "read date", "finish date", "finished reading", "completed", "gelesen am"],
  notes: ["notes", "comments", "comment", "review", "my review", "private notes", "notizen"],
  language: ["language", "lang", "sprache"],
  series_name: ["series", "series name", "reihe"],
  series_index: ["series index", "series number", "series #", "volume", "volume number"],
  binding: ["binding", "format", "edition type", "medium", "einband"],
  edition: ["edition", "auflage"],
  bought_at: ["shop", "store", "bought at", "purchased from"],
  condition: ["condition", "zustand"],
  location: ["location", "shelf location", "place", "standort"],
  summary: ["summary", "description", "blurb", "abstract", "beschreibung"],
}
const ALIAS_TABLE = new Map(Object.entries(ALIASES).flatMap(([target, names]) => names.map((name) => [name, target] as const)))
/** Every field a `mapping` may name (the backend's `columns.TARGETS`); the mock reads the ones in `ALIASES`. */
export const CSV_TARGETS = [...Object.keys(ALIASES), "buy_price", "buy_currency", "buy_date", "height", "width", "thickness", "dimensions", "added"]

export const normaliseHeader = (header: string) =>
  header.trim().replace(/^﻿/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").toLowerCase()

function mappingObject(raw: string): Record<string, string> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new CsvProblem("'mapping' is not valid JSON", "validation_error")
  }
  const isObject = !!parsed && typeof parsed === "object" && !Array.isArray(parsed)
  if (!isObject || !Object.values(parsed as object).every((v) => typeof v === "string")) {
    throw new CsvProblem("'mapping' must be a JSON object of header -> book field", "validation_error")
  }
  return parsed as Record<string, string>
}

/** `{header: field}` from the optional `mapping` form field (JSON); null when absent. */
export function parseMapping(raw: string | undefined): Map<string, string> | null {
  if (!raw?.trim()) return null
  const mapping = mappingObject(raw)
  const unknown = [...new Set(Object.values(mapping).filter((v) => !CSV_TARGETS.includes(v)))].sort()
  if (unknown.length) throw new CsvProblem(`Unknown book field(s) in 'mapping': ${unknown.join(", ")}`, "validation_error")
  return new Map(Object.entries(mapping).map(([header, target]) => [normaliseHeader(header), target]))
}

const unquote = (raw: string) => (raw.startsWith('"') && raw.endsWith('"') && raw.length > 1 ? raw.slice(1, -1).replace(/""/g, '"') : raw)
const newlines = (s: string) => s.split("\n").length - 1

/** Rows with the CSV line each starts on; quoted cells may span lines. Blank rows are left out. */
function parseRows(text: string, delimiter: string): { line: number; cells: string[] }[] {
  const d = delimiter === "\t" ? "\\t" : delimiter
  const token = new RegExp(`("(?:[^"]|"")*"|[^${d}\\r\\n]*)(${d}|\\r\\n|\\n|\\r|$)`, "y")
  const rows: { line: number; cells: string[] }[] = []
  let row: string[] = []
  let line = 1
  let rowLine = 1
  for (let at = 0; at < text.length; ) {
    token.lastIndex = at
    const [all, raw, end] = token.exec(text) ?? ["", "", ""]
    if (!all) break
    row.push(unquote(raw))
    line += newlines(raw)
    at += all.length
    if (end === delimiter) continue
    rows.push({ line: rowLine, cells: row })
    row = []
    if (end) line++
    rowLine = line
  }
  if (row.length) rows.push({ line: rowLine, cells: [...row, ""] })
  return rows.filter((r) => r.cells.some((c) => c.trim() !== ""))
}

const splitList = (value: string, pattern: RegExp) => [...new Set(value.split(pattern).map((v) => v.trim()).filter(Boolean))]

const STATUS: Record<string, NonNullable<Book["read_status"]>> = {
  read: "read", finished: "read", gelesen: "read",
  reading: "reading", "currently reading": "reading", "currently-reading": "reading",
  unread: "unread", "to-read": "unread", "to read": "unread", "want to read": "unread",
  abandoned: "abandoned", dnf: "abandoned", "did not finish": "abandoned",
}
const BINDING: [RegExp, NonNullable<Book["binding"]>][] = [
  [/hard(cover|back)|gebunden/i, "hardcover"],
  [/paperback|softcover|taschenbuch/i, "paperback"],
  [/e-?book|kindle|epub/i, "ebook"],
  [/audio/i, "audiobook"],
]
const CONDITIONS = ["mint", "near_mint", "very_good", "good", "fair", "poor"]
const LANGUAGES: Record<string, string> = { english: "en", german: "de", deutsch: "de", french: "fr", spanish: "es", italian: "it" }
const GOODREADS_SHELVES = new Set(["read", "currently-reading", "to-read"])
const GOODREADS_TITLE = /^(.*\S)\s+\(([^()]+),\s*#(\d+(?:\.\d+)?)\)$/

function isoDate(value: string): string | null {
  const ymd = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value)
  if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`
  const dmy = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value)
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : null
}

function publishedDate(value: string): string | null {
  if (/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value)) return value
  return isoDate(value) ?? /\b(\d{4})\b/.exec(value)?.[1] ?? null
}

/** What one row collects while its cells are read. */
interface Row {
  fields: Partial<Book>
  warnings: string[]
  authors: string[]
  tags: string[]
  notes: string[]
  goodreads: boolean
}

type Reader = (row: Row, value: string, header: string) => void

const drop = (row: Row, label: string, value: string, why: string) => row.warnings.push(`${label} '${value}' ${why}; dropped`)
const text =
  (field: "subtitle" | "publisher" | "series_name" | "edition" | "bought_at" | "location" | "summary"): Reader =>
  (row, value) => {
    row.fields[field] ??= value
  }
const date =
  (field: "started_date" | "read_date", label: string): Reader =>
  (row, value) => {
    const iso = isoDate(value)
    if (iso) row.fields[field] = iso
    else drop(row, label, value, "is not a date")
  }

const READERS: Record<string, Reader> = {
  title: (row, value) => {
    const series = row.goodreads ? GOODREADS_TITLE.exec(value) : null
    row.fields.title ??= series ? series[1] : value
    if (!series) return
    row.fields.series_name ??= series[2]
    row.fields.series_index ??= Number(series[3])
  },
  authors: (row, value, header) => row.authors.push(...splitList(value, normaliseHeader(header) === "additional authors" ? /,/ : /[;|&\n]/)),
  isbn: (row, value) => {
    if (row.fields.barcode) return
    const check = checkBarcode(value)
    if (!check.code) return drop(row, "isbn", value, "is not a valid ISBN")
    row.fields.barcode = check.code
    row.fields.isbn10 = check.isbn10
  },
  published_date: (row, value) => {
    if (row.fields.published_date) return
    const parsed = publishedDate(value)
    if (parsed) row.fields.published_date = parsed
    else drop(row, "published date", value, "is not a date")
  },
  page_count: (row, value) => {
    const pages = Number(value.replace(/,/g, ""))
    if (Number.isFinite(pages) && pages >= 0) row.fields.page_count = Math.trunc(pages)
    else drop(row, "pages", value, "is not a whole number")
  },
  rating: (row, value) => {
    const rating = Number(value.replace(",", "."))
    if (!Number.isFinite(rating) || rating < 0 || rating > 5) drop(row, "rating", value, "is not between 0 and 5")
    else if (rating > 0) row.fields.rating = Math.round(rating * 10) / 10
  },
  tags: (row, value) => row.tags.push(...splitList(value, /[,;|]/).filter((tag) => !(row.goodreads && GOODREADS_SHELVES.has(tag)))),
  categories: (row, value) => {
    row.fields.categories = splitList(value, /[,;|]/)
  },
  read_status: (row, value) => {
    const status = STATUS[value.toLowerCase()]
    if (status) row.fields.read_status = status
    else if (row.goodreads) row.tags.push(value)
    else drop(row, "status", value, "is not a reading status")
  },
  started_date: date("started_date", "date started"),
  read_date: date("read_date", "date read"),
  notes: (row, value) => row.notes.push(value),
  language: (row, value) => {
    const code = /^[a-z]{2}$/i.test(value) ? value.toLowerCase() : LANGUAGES[value.toLowerCase()]
    if (code) row.fields.language = code
    else drop(row, "language", value, "is not an ISO 639-1 code")
  },
  series_index: (row, value) => {
    const index = /\d+(?:[.,]\d+)?/.exec(value)?.[0]
    if (index) row.fields.series_index = Number(index.replace(",", "."))
  },
  binding: (row, value) => {
    row.fields.binding = BINDING.find(([pattern]) => pattern.test(value))?.[1] ?? "other"
  },
  condition: (row, value) => {
    const condition = value.toLowerCase().replace(/[\s-]+/g, "_")
    if (CONDITIONS.includes(condition)) row.fields.condition = condition as Book["condition"]
    else drop(row, "condition", value, "is not a known condition")
  },
  subtitle: text("subtitle"),
  publisher: text("publisher"),
  series_name: text("series_name"),
  edition: text("edition"),
  bought_at: text("bought_at"),
  location: text("location"),
  summary: text("summary"),
}

type Cells = { header: string; target: string; value: string }[]

/** One row to book fields; `warnings` collects what was dropped. */
function convert(cells: Cells, goodreads: boolean): Row {
  const row: Row = { fields: {}, warnings: [], authors: [], tags: [], notes: [], goodreads }
  for (const { header, target, value } of cells) {
    const clean = value.trim().replace(/^="(.*)"$/, "$1")
    if (clean) READERS[target]?.(row, clean, header)
  }
  if (row.authors.length) row.fields.authors = [...new Set(row.authors)]
  if (row.tags.length) row.fields.tags = [...new Set(row.tags)]
  if (row.notes.length) row.fields.notes = row.notes.join("\n\n")
  return row
}

const DELIMITERS = [",", ";", "\t"]

/** The rows of an upload as book fields (line numbers are CSV lines: the header is line 1). */
export function readCsv(text: string, source: CsvSource, mapping: Map<string, string> | null): CsvLine[] {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim()) ?? ""
  if (!firstLine) throw new CsvProblem("The CSV file is empty")
  const delimiter = DELIMITERS.reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best))
  const [header, ...rows] = parseRows(text, delimiter)
  const names = header.cells.map(normaliseHeader)
  const goodreads = source === "goodreads" || (source === "auto" && ["book id", "exclusive shelf", "my rating"].every((n) => names.includes(n)))
  const targets = names.map((name) => mapping?.get(name) ?? ALIAS_TABLE.get(name) ?? null)
  if (!targets.includes("title")) throw new CsvProblem("No title column found; name a column 'title' or send a 'mapping'")
  return rows.map(({ line, cells }) => {
    const known: Cells = cells.flatMap((value, i) => (targets[i] ? [{ header: header.cells[i], target: targets[i] as string, value }] : []))
    const { fields, warnings } = convert(known, goodreads)
    if (!fields.title) return { line, error: "title: Field required" }
    return { line, fields: { authors: [], ...fields }, warnings }
  })
}
