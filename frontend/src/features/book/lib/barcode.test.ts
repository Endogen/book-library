import { describe, expect, it } from "vitest"
import { barsOf, ean13CheckDigit, ean13Modules, isValidEan13 } from "./barcode"

describe("EAN-13", () => {
  it("computes the check digit", () => {
    expect(ean13CheckDigit("978044101359")).toBe(3)
    expect(isValidEan13("9780441013593")).toBe(true)
    expect(isValidEan13("9780441013594")).toBe(false)
    expect(isValidEan13("12345")).toBe(false)
  })

  it("encodes 95 modules with start, middle and end guards", () => {
    const modules = ean13Modules("9780441013593")!
    expect(modules).toHaveLength(95)
    expect(modules.startsWith("101")).toBe(true)
    expect(modules.slice(45, 50)).toBe("01010")
    expect(modules.endsWith("101")).toBe(true)
  })

  it("matches the textbook encoding of 4006381333931", () => {
    // first digit 4 -> parity LGLLGG; digits 0 0 6 3 8 1 | 3 3 3 9 3 1
    const left = ["0001101", "0100111", "0101111", "0111101", "0001001", "0110011"]
    const right = ["1000010", "1000010", "1000010", "1110100", "1000010", "1100110"]
    expect(ean13Modules("4006381333931")).toBe(`101${left.join("")}01010${right.join("")}101`)
  })

  it("refuses invalid codes", () => {
    expect(ean13Modules("9780441013594")).toBeNull()
  })

  it("groups modules into bars and flags the guards", () => {
    const bars = barsOf(ean13Modules("9780441013593")!)
    expect(bars.filter((b) => b.guard)).toHaveLength(6)
    expect(bars.every((b) => b.width >= 1 && b.width <= 4)).toBe(true)
  })
})
