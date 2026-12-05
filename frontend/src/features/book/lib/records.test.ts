import { describe, expect, it } from "vitest"
import type { Loan, Reading } from "@/lib/api/schemas"
import { dateRange, loanStatus, newestFirst, progressOf, readCountLabel, readingDays, shortDate, spanLabel, validDates } from "./records"

const reading = (over: Partial<Reading>): Reading => ({ id: "r", book_id: "b", started_on: null, finished_on: null, outcome: "read", note: null, created_at: "2024-01-01T00:00:00Z", updated_at: "2024-01-01T00:00:00Z", ...over })
const loan = (over: Partial<Loan>): Loan => ({ id: "l", book_id: "b", borrower: "Anna", lent_on: "2026-08-03", due_on: null, returned_on: null, note: null, created_at: "2026-08-03T00:00:00Z", updated_at: "2026-08-03T00:00:00Z", ...over })

describe("progressOf", () => {
  it("is the share of pages read, capped at the end of the book", () => {
    expect(progressOf(214, 480)).toEqual({ page: 214, total: 480, percent: 45 })
    expect(progressOf(900, 480)).toEqual({ page: 900, total: 480, percent: 100 })
  })
  it("has no share without a page count, and nothing without a page", () => {
    expect(progressOf(42, null)).toEqual({ page: 42, total: null, percent: null })
    expect(progressOf(null, 480)).toBeNull()
  })
})

describe("dates", () => {
  it("prints calendar days without a time zone shifting them", () => {
    expect(shortDate("2024-03-18")).toBe("Mar 18, 2024")
    expect(shortDate(null)).toBeNull()
  })
  it("prints a range, collapsing the shared year, and open ends", () => {
    expect(dateRange("2024-03-03", "2024-04-12")).toBe("Mar 3 – Apr 12, 2024")
    expect(dateRange("2023-12-20", "2024-01-05")).toBe("Dec 20, 2023 – Jan 5, 2024")
    expect(dateRange("2024-03-03", null)).toBe("Since Mar 3, 2024")
    expect(dateRange(null, "2024-04-12")).toBe("Finished Apr 12, 2024")
    expect(dateRange(null, null)).toBeNull()
  })
  it("counts the days of a read, both ends included", () => {
    expect(readingDays(reading({ started_on: "2024-03-01", finished_on: "2024-03-01" }))).toBe(1)
    expect(readingDays(reading({ started_on: "2024-03-01", finished_on: "2024-03-10" }))).toBe(10)
    expect(readingDays(reading({ started_on: "2024-03-01" }))).toBeNull()
  })
  it("says how long in words", () => {
    expect(spanLabel(1)).toBe("1 day")
    expect(spanLabel(12)).toBe("12 days")
    expect(spanLabel(45)).toBe("6 weeks")
    expect(spanLabel(130)).toBe("4 months")
    expect(spanLabel(800)).toBe("2 years")
  })
  it("checks that an end does not come before its start", () => {
    expect(validDates("2024-03-01", "2024-02-01")).toBe(false)
    expect(validDates("2024-03-01", "2024-03-01")).toBe(true)
    expect(validDates("", "2024-02-01")).toBe(true)
  })
})

describe("reads", () => {
  it("lists newest first", () => {
    const rows = [reading({ id: "a" }), reading({ id: "b" })]
    expect(newestFirst(rows).map((r) => r.id)).toEqual(["b", "a"])
  })
  it("counts finished reads", () => {
    expect(readCountLabel([reading({})])).toBeNull()
    expect(readCountLabel([reading({}), reading({})])).toBe("Read twice")
    expect(readCountLabel([reading({}), reading({}), reading({ outcome: "abandoned" }), reading({})])).toBe("Read 3 times")
  })
})

describe("loanStatus", () => {
  const today = "2026-12-05"
  it("says since when, and whether it is overdue", () => {
    expect(loanStatus(loan({}), today)).toMatchObject({ open: true, overdue: false, outFor: "4 months" })
    expect(loanStatus(loan({ due_on: "2026-12-20" }), today)).toMatchObject({ overdue: false, dueIn: "in 15 days" })
    expect(loanStatus(loan({ due_on: "2026-12-05" }), today)).toMatchObject({ overdue: false, dueIn: "today" })
    expect(loanStatus(loan({ due_on: "2026-10-15" }), today)).toMatchObject({ overdue: true, overdueBy: "7 weeks" })
  })
  it("a returned loan is never overdue", () => {
    expect(loanStatus(loan({ due_on: "2026-10-15", returned_on: "2026-11-01" }), today)).toMatchObject({ open: false, overdue: false, outFor: "3 months" })
  })
})
