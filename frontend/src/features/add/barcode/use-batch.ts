"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useReducer, useRef } from "react"
import { isApiError } from "@/lib/api/errors"
import { qk } from "@/lib/api/keys"
import { lookupApi } from "@/lib/api/resources"
import { batchReducer, loadTray, saveTray, savable, type BatchAction } from "./batch-store"

type Dispatch = (action: BatchAction) => void

/** What a finished lookup means for the tray. */
function outcomeOf(res: Awaited<ReturnType<typeof lookupApi.barcode>>, code: string): BatchAction {
  const candidate = res.merged ?? res.results.find((r) => r.candidate)?.candidate ?? null
  if (candidate) return { type: "found", code, candidate, duplicateId: res.duplicate_book_id }
  const error = res.results.find((r) => !r.ok)?.error
  const allFailed = res.results.length > 0 && res.results.every((r) => !r.ok)
  if (error && allFailed && !res.duplicate_book_id) return { type: "failed", code, message: error }
  return { type: "missing", code, duplicateId: res.duplicate_book_id }
}

/** Looks one code up and reports the outcome as a tray action. Provider failures never throw. */
async function lookupInto(code: string, dispatch: Dispatch): Promise<void> {
  try {
    dispatch(outcomeOf(await lookupApi.barcode(code), code))
  } catch (error) {
    dispatch({ type: "failed", code, message: isApiError(error) ? error.message : "The lookup failed." })
  }
}

/** Batch scan tray: queue codes, look each up in the background, save everything at the end. */
export function useBatch() {
  const qc = useQueryClient()
  const [items, dispatch] = useReducer(batchReducer, undefined, loadTray)
  const inflight = useRef(new Set<string>())

  useEffect(() => saveTray(items), [items])

  useEffect(() => {
    for (const item of items) {
      if (item.status !== "looking" || inflight.current.has(item.code)) continue
      inflight.current.add(item.code)
      void lookupInto(item.code, dispatch).finally(() => inflight.current.delete(item.code))
    }
  }, [items])

  const saveAll = useCallback(async () => {
    for (const item of savable(items)) {
      if (!item.candidate) continue
      dispatch({ type: "saving", code: item.code })
      try {
        const book = await lookupApi.importCandidate(item.candidate)
        dispatch({ type: "saved", code: item.code, bookId: book.id })
      } catch (error) {
        if (isApiError(error) && error.code === "barcode_exists") dispatch({ type: "missing", code: item.code, duplicateId: String(error.details?.book_id ?? "") || null })
        else dispatch({ type: "error", code: item.code, message: isApiError(error) ? error.message : "Could not save this book." })
      }
    }
    await Promise.all([qc.invalidateQueries({ queryKey: qk.books.all }), qc.invalidateQueries({ queryKey: qk.facets })])
  }, [items, qc])

  return { items, dispatch, saveAll }
}
