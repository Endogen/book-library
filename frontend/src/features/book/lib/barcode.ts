/** EAN-13 barcode geometry, so the detail page can draw a real barcode as SVG. */

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"] as const
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"] as const
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"] as const
/** Parity of the left six digits, chosen by the first digit. */
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"] as const

export function ean13CheckDigit(first12: string): number {
  const sum = [...first12].reduce((acc, ch, i) => acc + Number(ch) * (i % 2 === 0 ? 1 : 3), 0)
  return (10 - (sum % 10)) % 10
}

export function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12])
}

/** The 95 modules ("1" = bar) of an EAN-13 symbol, or null for anything that is not a valid code. */
export function ean13Modules(code: string): string | null {
  if (!isValidEan13(code)) return null
  const parity = PARITY[Number(code[0])]
  const left = [...code.slice(1, 7)].map((d, i) => (parity[i] === "L" ? L : G)[Number(d)]).join("")
  const right = [...code.slice(7)].map((d) => R[Number(d)]).join("")
  return `101${left}01010${right}101`
}

export interface Bar {
  x: number
  width: number
  /** Guard bars (start, middle, end) extend below the digits. */
  guard: boolean
}

const isGuard = (start: number) => start < 3 || (start >= 45 && start < 50) || start >= 92

/** Merge runs of "1" modules into rectangles. */
export function barsOf(modules: string): Bar[] {
  const bars: Bar[] = []
  let start = -1
  for (let i = 0; i <= modules.length; i++) {
    const on = modules[i] === "1"
    if (on && start < 0) start = i
    if (!on && start >= 0) {
      bars.push({ x: start, width: i - start, guard: isGuard(start) })
      start = -1
    }
  }
  return bars
}
