import { describe, expect, it } from "vitest"
import { checkBarcode, cleanBarcode, ean13CheckDigit, formatIsbn13, isValidIsbn10, isbn10ToIsbn13, isbn13ToIsbn10 } from "./isbn"

describe("checksums", () => {
  it("computes EAN-13 check digits", () => {
    expect(ean13CheckDigit("978044117271")).toBe(9)
    expect(ean13CheckDigit("978014312854")).toBe(0)
  })
  it("validates ISBN-10 including X", () => {
    expect(isValidIsbn10("0441172717")).toBe(true)
    expect(isValidIsbn10("080442957X")).toBe(true)
    expect(isValidIsbn10("0441172718")).toBe(false)
  })
  it("converts between ISBN-10 and ISBN-13", () => {
    expect(isbn10ToIsbn13("0441172717")).toBe("9780441172719")
    expect(isbn13ToIsbn10("9780441172719")).toBe("0441172717")
    expect(isbn13ToIsbn10("9791234567896")).toBeNull()
  })
})

describe("checkBarcode", () => {
  it("tolerates hyphens, spaces and Unicode dashes", () => {
    expect(cleanBarcode("978-0-441 17271‑9")).toBe("9780441172719")
    expect(checkBarcode("978-0-441-17271-9").code).toBe("9780441172719")
  })
  it("drops an ISBN label the way the backend does", () => {
    expect(cleanBarcode("ISBN-13: 9780441172719")).toBe("9780441172719")
    expect(cleanBarcode("ISBN-10: 0-441-17271-7")).toBe("0441172717")
    expect(cleanBarcode("isbn:9780441172719")).toBe("9780441172719")
    expect(cleanBarcode("ISBN 978 0 441 17271 9")).toBe("9780441172719")
    expect(checkBarcode("ISBN-13: 9780441172719").code).toBe("9780441172719")
  })
  it("promotes ISBN-10 to EAN-13 and remembers the ISBN-10", () => {
    const r = checkBarcode("0-441-17271-7")
    expect(r).toMatchObject({ valid: true, code: "9780441172719", isbn10: "0441172717", isBookland: true })
  })
  it("promotes UPC-A to EAN-13", () => {
    expect(checkBarcode("036000291452").code).toBe("0036000291452")
  })
  it("accepts a lowercase trailing x", () => {
    expect(checkBarcode("080442957x").code).toBe("9780804429573")
  })
  it("explains problems as the owner types", () => {
    expect(checkBarcode("").issue).toBe("empty")
    expect(checkBarcode("97804").message).toBe("5 of 10 or 13 digits")
    expect(checkBarcode("97804411727191").message).toContain("14 digits")
    expect(checkBarcode("97804411727AB").issue).toBe("chars")
    expect(checkBarcode("9780441172715").issue).toBe("checksum")
  })
  it("flags non-book EAN-13 as valid but not bookland", () => {
    const r = checkBarcode("4006381333931")
    expect(r.valid).toBe(true)
    expect(r.isBookland).toBe(false)
  })
  it("formats ISBN-13 for display", () => {
    expect(formatIsbn13("9780441172719")).toBe("978-0-44117-271-9")
  })
})
