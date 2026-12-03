"use client"

import { useState } from "react"

interface Seen {
  total: number
  signature: string
}

interface Announcement {
  seen: Seen | null
  message: string
}

/** What a screen reader hears about a result set: the count, or that nothing matched. */
export function describeResult(total: number): string {
  if (total === 0) return "No books match"
  return `${total} ${total === 1 ? "book" : "books"}`
}

/**
 * Next announcement: nothing until the result has settled, nothing for the first settled result (the page itself
 * is its announcement), then a message whenever the count or the filters/sort that produced it change.
 */
export function nextAnnouncement(previous: Announcement, total: number, settled: boolean, signature: string): Announcement {
  if (!settled) return previous
  const { seen } = previous
  if (seen === null) return { seen: { total, signature }, message: "" }
  if (seen.total === total && seen.signature === signature) return previous
  return { seen: { total, signature }, message: describeResult(total) }
}

interface ResultAnnouncerProps {
  total: number
  /** False while a (re)fetch for the current filters is in flight; the count shown then may be the previous result's. */
  settled: boolean
  /** Identifies the filters and sort the count belongs to. */
  signature: string
}

/** A visually hidden polite live region that tells screen reader users how many books the filters left. */
export function ResultAnnouncer({ total, settled, signature }: ResultAnnouncerProps) {
  const [announcement, setAnnouncement] = useState<Announcement>({ seen: null, message: "" })
  const next = nextAnnouncement(announcement, total, settled, signature)
  // Derived state: adjusting it while rendering avoids a flash of the stale message (React docs, "storing information from previous renders").
  if (next !== announcement) setAnnouncement(next)
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="result-announcer">
      {next.message}
    </div>
  )
}
