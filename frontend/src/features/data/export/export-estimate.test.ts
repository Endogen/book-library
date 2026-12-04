import { beforeEach, describe, expect, it } from "vitest"
import {
  AVG_COVER_BYTES,
  AVG_FILE_BYTES,
  AVG_RECORD_BYTES,
  LAST_EXPORT_KEY,
  estimateExportBytes,
  parseLastExport,
  readLastExportRaw,
  recordLastExport,
  type LastExport,
} from "./export-estimate"

const base = { books: 100, withFile: 10, withCover: 90, includeFiles: true, includeImages: true }

describe("estimateExportBytes", () => {
  it("without history, sums records, covers and digital copies from rough averages", () => {
    expect(estimateExportBytes(base)).toBe(100 * AVG_RECORD_BYTES + 90 * AVG_COVER_BYTES + 10 * AVG_FILE_BYTES)
  })

  it("leaves covers out when images are off, and files out when digital copies are off", () => {
    expect(estimateExportBytes({ ...base, includeImages: false })).toBe(100 * AVG_RECORD_BYTES + 10 * AVG_FILE_BYTES)
    expect(estimateExportBytes({ ...base, includeFiles: false })).toBe(100 * AVG_RECORD_BYTES + 90 * AVG_COVER_BYTES)
    expect(estimateExportBytes({ ...base, includeFiles: false, includeImages: false })).toBe(100 * AVG_RECORD_BYTES)
  })

  it("assumes every book has a cover when that is unknown", () => {
    expect(estimateExportBytes({ ...base, withCover: null })).toBe(100 * AVG_RECORD_BYTES + 100 * AVG_COVER_BYTES + 10 * AVG_FILE_BYTES)
  })

  it("prefers the measured size per book of the last export with the same options", () => {
    const reference: LastExport = { at: "2026-12-01T10:00:00Z", bytes: 5_000_000, books: 50, includeFiles: true, includeImages: true, scope: "all" }
    expect(estimateExportBytes({ ...base, reference })).toBe(10_000_000)
  })

  it("ignores a reference taken with different toggles", () => {
    const reference: LastExport = { at: "2026-12-01T10:00:00Z", bytes: 5_000_000, books: 50, includeFiles: false, includeImages: true, scope: "all" }
    expect(estimateExportBytes({ ...base, reference })).toBe(estimateExportBytes(base))
  })

  it("is zero for nothing", () => {
    expect(estimateExportBytes({ ...base, books: 0, withFile: 0, withCover: 0 })).toBe(0)
  })
})

describe("last export memory", () => {
  beforeEach(() => window.localStorage.clear())
  const readLastExport = () => parseLastExport(readLastExportRaw())

  it("round-trips", () => {
    const entry: LastExport = { at: "2026-12-02T09:00:00Z", bytes: 123, books: 4, includeFiles: true, includeImages: false, scope: "selection" }
    recordLastExport(entry)
    expect(readLastExport()).toEqual(entry)
  })

  it("is null when nothing was stored or the stored value is damaged", () => {
    expect(readLastExport()).toBeNull()
    window.localStorage.setItem(LAST_EXPORT_KEY, "garbage")
    expect(readLastExport()).toBeNull()
    window.localStorage.setItem(LAST_EXPORT_KEY, JSON.stringify({ at: 5 }))
    expect(readLastExport()).toBeNull()
  })
})
