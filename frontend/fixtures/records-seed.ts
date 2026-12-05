/**
 * The reading log, loans, quotes and reviews of a few fixture books, so the demo and the e2e suite show every state:
 * a re-read (Dune), an open read with a bookmark (Pride and Prejudice, Gödel, Escher, Bach), an abandoned read (The
 * Rings of Saturn), a loan with no due date (Neuromancer), an overdue one plus a past loan (A Wizard of Earthsea),
 * quotes with pages and notes, and reviews. The books' own status, dates and borrower are derived from these
 * (`withLog` in records.ts), never written here. Quotes come from public-domain books only.
 */
import type { Book, Loan, Quote, Reading } from "../src/lib/api/schemas"

type Seeded = Pick<Book, "readings" | "loans" | "quotes" | "review" | "current_page">

const at = (day: string) => `${day}T09:00:00Z`

function read(book: string, n: number, outcome: Reading["outcome"], started: string | null, finished: string | null, note: string | null = null): Reading {
  const stamp = at(finished ?? started ?? "2024-01-01")
  return { id: `${book}-read-${n}`, book_id: book, started_on: started, finished_on: finished, outcome, note, created_at: stamp, updated_at: stamp }
}

function loan(book: string, n: number, borrower: string, lent: string, due: string | null, returned: string | null, note: string | null = null): Loan {
  return { id: `${book}-loan-${n}`, book_id: book, borrower, lent_on: lent, due_on: due, returned_on: returned, note, created_at: at(lent), updated_at: at(returned ?? lent) }
}

function quote(book: string, n: number, text: string, page: string | null, note: string | null, day: string): Quote {
  return { id: `${book}-quote-${n}`, book_id: book, text, page, note, created_at: at(day), updated_at: at(day) }
}

const NONE: Seeded = { readings: [], loans: [], quotes: [], review: null, current_page: null }

export const RECORD_SEEDS: Record<string, Partial<Seeded>> = {
  b01: {
    readings: [
      read("b01", 1, "read", "2015-06-02", "2015-07-10", "A battered summer paperback from the station kiosk."),
      read("b01", 2, "read", "2024-02-01", "2024-02-28", "Second time round, the politics land much harder."),
    ],
    loans: [loan("b01", 1, "Felix", "2023-05-02", "2023-06-30", "2023-07-20", "Came back late, with sand in the spine.")],
    review: "A slow, enormous build that pays off in its last hundred pages. Better the second time, when you know what everyone wants and why.",
  },
  b03: {
    readings: [read("b03", 1, "read", "2009-03-14", "2009-04-02"), read("b03", 2, "reading", "2024-08-20", null, "Reading the first edition slowly, a chapter an evening.")],
    current_page: 214,
    quotes: [
      quote("b03", 1, "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.", "1", "The opening every reader knows.", "2024-08-20"),
      quote("b03", 2, "I declare after all there is no enjoyment like reading!", "55", null, "2024-08-29"),
      quote("b03", 3, "There is a stubbornness about me that never can bear to be frightened at the will of others.", "174", "Elizabeth at Rosings.", "2024-09-12"),
    ],
  },
  b04: {
    loans: [loan("b04", 1, "Anna", "2026-08-03", null, null, "Promised to keep it out of the rain.")],
  },
  b06: {
    review: "A small, strange, kind book. The House stays with you long after the tide goes out.",
  },
  b07: {
    readings: [read("b07", 1, "abandoned", "2023-11-02", null, "Stopped on page 120. Beautiful, but not this winter.")],
  },
  b09: {
    loans: [loan("b09", 1, "Mira", "2025-02-01", null, "2025-03-09"), loan("b09", 2, "Jonas", "2026-09-10", "2026-10-15", null, "For his daughter's school project.")],
  },
  b10: {
    review: "Funny, savage and tender by turns. Behemoth the cat deserves a book of his own.",
  },
  b11: {
    readings: [read("b11", 1, "reading", "2024-06-01", null)],
    current_page: 312,
  },
}

/** The seeded records of a fixture book, or none. */
export const recordsOf = (id: string): Seeded => ({ ...NONE, ...RECORD_SEEDS[id] })
