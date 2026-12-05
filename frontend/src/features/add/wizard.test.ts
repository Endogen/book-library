import { afterEach, describe, expect, it, vi } from "vitest"
import { CAPTURE_ROUTE, SCAN_ROUTE, barcodeBack, barcodeHref, barcodeProgress, parseBarcodeRoute, parsePhotoRoute, photoBack, photoHref } from "./wizard"

const q = (s: string) => new URLSearchParams(s)

describe("barcode route", () => {
  it("defaults to the scan step", () => {
    expect(parseBarcodeRoute(q(""))).toEqual(SCAN_ROUTE)
    expect(parseBarcodeRoute(q("step=nonsense"))).toEqual(SCAN_ROUTE)
  })
  it("only opens result/review for a valid code, normalising ISBN-10 and hyphens", () => {
    expect(parseBarcodeRoute(q("step=result&code=9780441478125"))).toMatchObject({ step: "result", code: "9780441478125" })
    expect(parseBarcodeRoute(q("step=result&code=978-0-441-47812-5")).code).toBe("9780441478125")
    expect(parseBarcodeRoute(q("step=review&code=0441478123")).code).toBe("9780441478125")
    expect(parseBarcodeRoute(q("step=result&code=9780441478126"))).toEqual(SCAN_ROUTE)
    expect(parseBarcodeRoute(q("step=review"))).toEqual(SCAN_ROUTE)
  })
  it("needs a book id for done and keeps batch mode", () => {
    expect(parseBarcodeRoute(q("step=done"))).toEqual(SCAN_ROUTE)
    expect(parseBarcodeRoute(q("step=done&book=b1"))).toMatchObject({ step: "done", book: "b1" })
    expect(parseBarcodeRoute(q("mode=batch"))).toMatchObject({ step: "scan", mode: "batch" })
    expect(parseBarcodeRoute(q("step=batch"))).toMatchObject({ step: "batch", mode: "batch" })
  })
  it("round-trips through href", () => {
    for (const s of ["step=result&code=9780441478125", "step=review&code=9780441478125&mode=batch", "step=done&book=b1", "mode=batch", "step=batch&mode=batch"]) {
      const route = parseBarcodeRoute(q(s))
      expect(parseBarcodeRoute(new URL(barcodeHref(route), "http://x").searchParams)).toEqual(route)
    }
    expect(barcodeHref(SCAN_ROUTE)).toBe("/add/barcode")
  })
  it("walks back review -> result -> scan and keeps the mode", () => {
    const review = parseBarcodeRoute(q("step=review&code=9780441478125&mode=batch"))
    const result = barcodeBack(review)
    expect(result).toMatchObject({ step: "result", code: "9780441478125" })
    expect(barcodeBack(result!)).toMatchObject({ step: "scan", mode: "batch" })
    expect(barcodeBack(SCAN_ROUTE)).toBeNull()
    expect(barcodeProgress(review).index).toBe(2)
  })
})

describe("photo route", () => {
  it("needs a title to match or review", () => {
    expect(parsePhotoRoute(q("step=match"))).toEqual(CAPTURE_ROUTE)
    expect(parsePhotoRoute(q("step=match&title=Piranesi&author=Susanna+Clarke"))).toMatchObject({ step: "match", title: "Piranesi", author: "Susanna Clarke" })
    expect(parsePhotoRoute(q("step=review&title=%20"))).toEqual(CAPTURE_ROUTE)
  })
  it("round-trips and walks back", () => {
    const route = parsePhotoRoute(q("step=review&title=Piranesi&author=Clarke"))
    expect(parsePhotoRoute(new URL(photoHref(route), "http://x").searchParams)).toEqual(route)
    expect(photoBack(route)?.step).toBe("match")
    expect(photoBack(photoBack(route)!)?.step).toBe("read")
    expect(photoBack(CAPTURE_ROUTE)).toBeNull()
  })
  it("done needs a book", () => {
    expect(parsePhotoRoute(q("step=done"))).toEqual(CAPTURE_ROUTE)
    expect(parsePhotoRoute(q("step=done&book=x")).book).toBe("x")
  })
})

describe("wizard hrefs in the server build and the static export", () => {
  afterEach(() => vi.unstubAllEnvs())

  /** What Next's router does to an href before it navigates (and fetches the step's payload). */
  async function routed(href: string, env: Record<string, string>): Promise<string> {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
    const { normalizePathTrailingSlash } = await import("next/dist/client/normalize-trailing-slash")
    return normalizePathTrailingSlash(href)
  }
  const steps = [
    photoHref({ ...CAPTURE_ROUTE, step: "read" }),
    photoHref({ step: "review", title: "Piranesi", author: "Susanna Clarke", book: null }),
    barcodeHref({ ...SCAN_ROUTE, step: "result", code: "9780441478125" }),
    barcodeHref({ ...SCAN_ROUTE, mode: "batch" }),
  ]

  it("are written once, without a trailing slash", () => {
    expect(steps).toEqual([
      "/add/photo?step=read",
      "/add/photo?step=review&title=Piranesi&author=Susanna+Clarke",
      "/add/barcode?step=result&code=9780441478125",
      "/add/barcode?mode=batch",
    ])
  })

  it("stay as they are in the server build (trailingSlash off)", async () => {
    for (const href of steps) expect(await routed(href, {})).toBe(href)
  })

  it("get the slash the export's pages need from the router (trailingSlash on, as next.config sets it for the demo)", async () => {
    // Under `skipTrailingSlashRedirect` (__NEXT_MANUAL_TRAILING_SLASH) the router would leave them alone and ask a static
    // host for `add/photo.txt`; next.config.test.ts checks the demo build does not set it.
    const exported = await Promise.all(steps.map((href) => routed(href, { __NEXT_TRAILING_SLASH: "true" })))
    expect(exported).toEqual([
      "/add/photo/?step=read",
      "/add/photo/?step=review&title=Piranesi&author=Susanna+Clarke",
      "/add/barcode/?step=result&code=9780441478125",
      "/add/barcode/?mode=batch",
    ])
  })
})
