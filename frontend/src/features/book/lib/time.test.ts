import { afterEach, describe, expect, it } from "vitest"
import { calendarDate, relativeTime } from "./time"

const now = Date.parse("2026-12-02T12:00:00Z")
const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString()

describe("relativeTime", () => {
  it("is just now for a fresh timestamp", () => {
    expect(relativeTime(ago(10), now)).toBe("just now")
  })
  it("picks the largest fitting unit", () => {
    expect(relativeTime(ago(5 * 60), now)).toBe("5 minutes ago")
    expect(relativeTime(ago(3 * 3600), now)).toBe("3 hours ago")
    expect(relativeTime(ago(26 * 3600), now)).toBe("yesterday")
    expect(relativeTime(ago(3 * 86400), now)).toBe("3 days ago")
    expect(relativeTime(ago(40 * 86400), now)).toBe("last month")
  })
  it("handles the future and bad input", () => {
    expect(relativeTime(new Date(now + 2 * 3600 * 1000).toISOString(), now)).toBe("in 2 hours")
    expect(relativeTime("nonsense", now)).toBeNull()
    expect(relativeTime(null, now)).toBeNull()
  })
})

describe("calendarDate", () => {
  const zone = process.env.TZ
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  it.each(["America/Los_Angeles", "Europe/Berlin", "Pacific/Auckland"])("keeps a date at the precision it was given, in any time zone (%s)", (tz) => {
    process.env.TZ = tz
    expect(calendarDate("1965")).toBe("1965")
    expect(calendarDate("1965-08")).toBe("August 1965")
    expect(calendarDate("1965-08-01")).toBe("August 1, 1965")
  })

  it("passes through what it cannot read and says nothing for a missing date", () => {
    expect(calendarDate("unknown")).toBe("unknown")
    expect(calendarDate(null)).toBeNull()
  })
})
