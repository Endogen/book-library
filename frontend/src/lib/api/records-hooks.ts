"use client"

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { invalidateBooks, useAuth } from "./hooks"
import { qk } from "./keys"
import { booksApi, recordsApi } from "./resources"
import type { Book, LoanInput, LoanPatch, QuoteInput, QuotePatch, ReadingInput, ReadingPatch } from "./schemas"

/**
 * After a change to a book's readings, loans or quotes the server answers only the child, but the book's mirrored
 * fields (`read_status`, dates, `current_page`, `lent_to`) may have moved: refetch the book, every list and count that
 * shows them (`invalidateBooks`), and the cross-book loan and quote lists.
 */
export function refetchAfterRecordWrite(qc: QueryClient) {
  return Promise.all([invalidateBooks(qc), qc.invalidateQueries({ queryKey: qk.loans.all }), qc.invalidateQueries({ queryKey: qk.quotes.all })])
}

function useRecordMutation<V, R>(write: (vars: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: write, onSuccess: () => refetchAfterRecordWrite(qc) })
}

/* ---------------------------------------------------------------- readings */

export const useAddReading = (bookId: string) => useRecordMutation((input: ReadingInput) => recordsApi.addReading(bookId, input))
export const useUpdateReading = (bookId: string) => useRecordMutation(({ id, patch }: { id: string; patch: ReadingPatch }) => recordsApi.updateReading(bookId, id, patch))
export const useRemoveReading = (bookId: string) => useRecordMutation((id: string) => recordsApi.removeReading(bookId, id))

/**
 * Moves the bookmark of the open read (`PATCH /books/{id}` with `current_page`; the server keeps it only while a read
 * is open). The page changes in the cache at once and rolls back if the save fails; the review goes the same way.
 */
function useBookFieldWrite<K extends "current_page" | "review">(bookId: string, field: K) {
  const qc = useQueryClient()
  const key = qk.books.detail(bookId)
  return useMutation({
    mutationFn: (value: Book[K]) => booksApi.update(bookId, { [field]: value }),
    onMutate: async (value) => {
      await qc.cancelQueries({ queryKey: key })
      const previous = qc.getQueryData<Book>(key)
      if (previous) qc.setQueryData<Book>(key, { ...previous, [field]: value })
      return { previous }
    },
    onError: (_error, _value, context) => {
      if (context?.previous) qc.setQueryData(key, context.previous)
    },
    onSuccess: (book) => qc.setQueryData(key, book),
    onSettled: () => invalidateBooks(qc),
  })
}

export const useSetCurrentPage = (bookId: string) => useBookFieldWrite(bookId, "current_page")
export const useSetReview = (bookId: string) => useBookFieldWrite(bookId, "review")

/* ------------------------------------------------------------------- loans */

export const useAddLoan = (bookId: string) => useRecordMutation((input: LoanInput) => recordsApi.addLoan(bookId, input))
export const useUpdateLoan = (bookId: string) => useRecordMutation(({ id, patch }: { id: string; patch: LoanPatch }) => recordsApi.updateLoan(bookId, id, patch))
export const useRemoveLoan = (bookId: string) => useRecordMutation((id: string) => recordsApi.removeLoan(bookId, id))

/* ------------------------------------------------------------------ quotes */

export const useAddQuote = (bookId: string) => useRecordMutation((input: QuoteInput) => recordsApi.addQuote(bookId, input))
export const useUpdateQuote = (bookId: string) => useRecordMutation(({ id, patch }: { id: string; patch: QuotePatch }) => recordsApi.updateQuote(bookId, id, patch))
export const useRemoveQuote = (bookId: string) => useRecordMutation((id: string) => recordsApi.removeQuote(bookId, id))

/* ------------------------------------------------------- cross-book lists */

/** Every loan across the collection (owner only; visitors would get 401). */
export function useLoans(open?: boolean) {
  const { authenticated } = useAuth()
  return useQuery({ queryKey: qk.loans.list(open), queryFn: ({ signal }) => recordsApi.loans({ open, limit: 200 }, signal), enabled: authenticated })
}

/** Quotes across the collection or of one book, newest first. */
export function useQuotes(q = "", bookId?: string) {
  return useQuery({ queryKey: qk.quotes.list(q, bookId), queryFn: ({ signal }) => recordsApi.quotes({ q, book_id: bookId, limit: 200 }, signal) })
}
