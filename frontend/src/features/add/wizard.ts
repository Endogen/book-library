import { checkBarcode } from "@/lib/isbn"

/**
 * The add wizards keep their position in the URL, so reload, back and shared links all land on the same step.
 * This module is the state machine: parse a search string into a *valid* route (never a step whose inputs are
 * missing), build hrefs, and say where "back" goes. No React, no router.
 */

type Params = { get(name: string): string | null }

/* ------------------------------------------------------------- barcode flow */

export const BARCODE_BASE = "/add/barcode"

export type BarcodeStep = "scan" | "result" | "review" | "done" | "batch"

export interface BarcodeRoute {
  step: BarcodeStep
  /** Normalised EAN-13 being looked up (result/review). */
  code: string | null
  /** Batch mode keeps scanning and queues hits instead of opening the result step. */
  mode: "single" | "batch"
  /** Saved book id (done). */
  book: string | null
}

export const SCAN_ROUTE: BarcodeRoute = { step: "scan", code: null, mode: "single", book: null }

const BARCODE_STEPS: readonly BarcodeStep[] = ["scan", "result", "review", "done", "batch"]

export function parseBarcodeRoute(params: Params): BarcodeRoute {
  const mode = params.get("mode") === "batch" ? "batch" : "single"
  const raw = params.get("step")
  const step = BARCODE_STEPS.find((s) => s === raw) ?? "scan"
  const code = checkBarcode(params.get("code") ?? "").code
  const book = params.get("book")
  if ((step === "result" || step === "review") && code) return { step, code, mode, book: null }
  if (step === "done" && book) return { step, code: null, mode, book }
  if (step === "batch") return { step, code: null, mode: "batch", book: null }
  return { ...SCAN_ROUTE, mode }
}

export function barcodeHref(route: BarcodeRoute, base = BARCODE_BASE): string {
  const q = new URLSearchParams()
  if (route.step !== "scan") q.set("step", route.step)
  if (route.code && (route.step === "result" || route.step === "review")) q.set("code", route.code)
  if (route.book && route.step === "done") q.set("book", route.book)
  if (route.mode === "batch") q.set("mode", "batch")
  const qs = q.toString()
  return qs ? `${base}?${qs}` : base
}

/** Where the Back button goes from `route`; null at the first step. */
export function barcodeBack(route: BarcodeRoute): BarcodeRoute | null {
  switch (route.step) {
    case "review":
      return { ...route, step: "result" }
    case "result":
    case "batch":
      return { ...SCAN_ROUTE, mode: route.mode }
    default:
      return null
  }
}

/** Steps shown in the progress bar, with the one the route is on. */
export function barcodeProgress(route: BarcodeRoute): { steps: readonly string[]; index: number } {
  const steps = ["Scan", "Compare", "Review", "Saved"] as const
  const index = { scan: 0, batch: 1, result: 1, review: 2, done: 3 }[route.step]
  return { steps, index }
}

/* --------------------------------------------------------------- photo flow */

export const PHOTO_BASE = "/add/photo"

export type PhotoStep = "capture" | "read" | "match" | "review" | "done"

export interface PhotoRoute {
  step: PhotoStep
  title: string
  author: string
  book: string | null
}

export const CAPTURE_ROUTE: PhotoRoute = { step: "capture", title: "", author: "", book: null }

const PHOTO_STEPS: readonly PhotoStep[] = ["capture", "read", "match", "review", "done"]

/**
 * `read` depends on the in-memory photo, so a reload there is sent back to `capture` by the flow. `review` does not need it:
 * its form is filled from the title and author in the URL (the photo and the provider's picture are extras, and "enter by hand"
 * arrives here without any photo), so a reload keeps the form. `match` and `review` need a title; `done` needs a book id.
 */
export function parsePhotoRoute(params: Params): PhotoRoute {
  const raw = params.get("step")
  const step = PHOTO_STEPS.find((s) => s === raw) ?? "capture"
  const title = (params.get("title") ?? "").slice(0, 300)
  const author = (params.get("author") ?? "").slice(0, 200)
  const book = params.get("book")
  if ((step === "match" || step === "review") && title.trim()) return { step, title, author, book: null }
  if (step === "done" && book) return { step, title: "", author: "", book }
  if (step === "read") return { step, title, author, book: null }
  return CAPTURE_ROUTE
}

/** Which URL parameters each photo step carries. */
const PHOTO_PARAMS: Record<PhotoStep, readonly (keyof PhotoRoute)[]> = {
  capture: [],
  read: ["title", "author"],
  match: ["title", "author"],
  review: ["title", "author"],
  done: ["book"],
}

export function photoHref(route: PhotoRoute, base = PHOTO_BASE): string {
  const q = new URLSearchParams()
  if (route.step !== "capture") q.set("step", route.step)
  for (const key of PHOTO_PARAMS[route.step]) {
    const value = route[key]
    if (value) q.set(key, value)
  }
  const qs = q.toString()
  return qs ? `${base}?${qs}` : base
}

export function photoBack(route: PhotoRoute): PhotoRoute | null {
  switch (route.step) {
    case "review":
      return { ...route, step: "match" }
    case "match":
      return { ...route, step: "read" }
    case "read":
      return CAPTURE_ROUTE
    default:
      return null
  }
}

export function photoProgress(route: PhotoRoute): { steps: readonly string[]; index: number } {
  return { steps: ["Photo", "Read", "Match", "Review", "Saved"], index: PHOTO_STEPS.indexOf(route.step) }
}
