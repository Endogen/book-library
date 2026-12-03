/** Human wording for failed analytics queries (422 invalid_query, 504 query_timeout, network, everything else). */
import { isApiError } from "@/lib/api/errors"

export interface QueryProblem {
  title: string
  hint: string
  /** A retry can help (timeouts, network); invalid queries need editing instead. */
  retryable: boolean
}

/** What a visitor sees where a chart is built from the owner's private details. */
export const OWNER_ONLY_PROBLEM: QueryProblem = {
  title: "Only the owner sees this",
  hint: "This is built from private details (what was paid, where books are kept, who has them). Log in to see it.",
  retryable: false,
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null)

export function describeQueryError(error: unknown): QueryProblem {
  if (!isApiError(error)) return { title: "Could not load this chart", hint: "Check your connection and try again.", retryable: true }
  if (error.code === "owner_only") return OWNER_ONLY_PROBLEM
  if (error.code === "query_timeout" || error.status === 504) return { title: "This took too long", hint: "Narrow the date range or add a filter, then try again.", retryable: true }
  if (error.code === "invalid_query" || error.status === 422) {
    const suggestion = text(error.details?.suggestion)
    return { title: "This query is not valid", hint: [error.message, suggestion && `Try: ${suggestion}`].filter(Boolean).join(" "), retryable: false }
  }
  return { title: "Could not load this chart", hint: error.message, retryable: error.status >= 500 }
}
