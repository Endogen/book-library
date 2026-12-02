/**
 * Title and author guess from OCR lines of a book cover.
 *
 * Covers put the title in the biggest type and the author in a smaller line that looks like a name (or starts
 * with "by"). Everything else (taglines, praise, series marks) is noise the owner can still tap into a field.
 */

export interface OcrLine {
  text: string
  /** 0-100 as reported by the engine. */
  confidence: number
  /** Glyph height in pixels: the best proxy for type size. */
  height: number
  /** Distance from the top of the picture. */
  top: number
}

export interface CoverLine extends OcrLine {
  id: number
}

export interface CoverGuess {
  title: string
  author: string
  /** Cleaned, reading-order lines for tap-to-assign. */
  lines: CoverLine[]
  titleIds: number[]
  authorId: number | null
}

const MIN_CONFIDENCE = 35
const MIN_LETTER_RATIO = 0.6
const BY_PREFIX = /^(?:written\s+)?(?:by|von|de|par|di)\s+(.{3,})$/i
const NOISE =
  /^(?:a\s+novel|ein\s+roman|roman|a\s+memoir|a\s+thriller|bestseller|international\s+bestseller|#\s?\d+|the\s+(?:new\s+york\s+times|sunday\s+times)|now\s+a\s+(?:major|netflix)|soon\s+to\s+be|winner\s+of|author\s+of|spiegel|der\s+spiegel|\d+\s+million|\d+\s+copies|[“"'‘].*[”"'’]$)/i
const CONNECTORS = new Set(["van", "von", "de", "der", "den", "la", "le", "du", "di", "da", "dos", "del", "y", "bin", "al", "ter", "ten"])
/** A title usually opens with an article; a person's name never does. */
const ARTICLES = new Set(["the", "a", "an", "die", "der", "das", "ein", "eine", "le", "la", "les", "el", "il", "de", "het"])
const WORD = /^[\p{Lu}][\p{L}'’.-]*$/u

const tidy = (text: string): string =>
  text
    .replace(/[|_~=<>{}[\]\\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}#"“'‘]+|[^\p{L}\p{N}.!?"”'’]+$/gu, "")
    .trim()

const letterRatio = (text: string): number => {
  const compact = text.replace(/\s/g, "")
  return compact.length === 0 ? 0 : (compact.match(/\p{L}/gu)?.length ?? 0) / compact.length
}

/** Drops engine garbage and sorts into reading order. */
export function cleanLines(raw: readonly OcrLine[]): CoverLine[] {
  return raw
    .map((line) => ({ ...line, text: tidy(line.text) }))
    .filter((line) => line.text.length >= 2 && line.confidence >= MIN_CONFIDENCE && letterRatio(line.text) >= MIN_LETTER_RATIO)
    .sort((a, b) => a.top - b.top)
    .map((line, id) => ({ ...line, id }))
}

const isUpper = (word: string): boolean => word.length > 1 && word === word.toUpperCase() && /\p{L}/u.test(word)

/** "Susanna Clarke", "MARLEN HAUSHOFER", "Ursula K. Le Guin", "Ludwig van Beethoven". */
export function looksLikeName(text: string): boolean {
  const words = text.split(" ")
  if (words.length < 2 || words.length > 5 || /\d/.test(text) || ARTICLES.has(words[0].toLowerCase())) return false
  const named = words.filter((w) => !CONNECTORS.has(w.toLowerCase()))
  return named.length >= 2 && named.every((w) => WORD.test(w) || isUpper(w))
}

const stripBy = (text: string): string | null => BY_PREFIX.exec(text)?.[1]?.trim() ?? null
const isNoise = (text: string): boolean => NOISE.test(text)

function pickAuthor(lines: CoverLine[], titleHeight: number): CoverLine | null {
  const by = lines.find((l) => stripBy(l.text) !== null)
  if (by) return by
  const names = lines.filter((l) => !isNoise(l.text) && looksLikeName(l.text))
  const smaller = names.filter((l) => l.height <= titleHeight * 0.95)
  const pool = smaller.length > 0 ? smaller : names
  return pool.reduce<CoverLine | null>((best, l) => (best === null || l.height > best.height ? l : best), null)
}

const similarSize = (a: number, b: number): boolean => a > 0 && b / a >= 0.72 && b / a <= 1.4

/** The tallest line plus its neighbours of about the same type size (multi-line titles). */
function titleBlock(lines: CoverLine[], at: number, blocked: ReadonlySet<number>): CoverLine[] {
  const base = lines[at]
  const usable = (i: number) => i >= 0 && i < lines.length && !blocked.has(lines[i].id) && !isNoise(lines[i].text) && similarSize(base.height, lines[i].height)
  let from = at
  let to = at
  while (usable(from - 1)) from--
  while (usable(to + 1)) to++
  return lines.slice(from, to + 1)
}

/** The tallest line, unless that is the author's name and a clearly present non-name line can be the title. */
function titleAnchor(candidates: CoverLine[]): CoverLine {
  const tallest = candidates.reduce((a, b) => (b.height > a.height ? b : a))
  if (!looksLikeName(tallest.text)) return tallest
  const rivals = candidates.filter((l) => l.id !== tallest.id && !looksLikeName(l.text) && stripBy(l.text) === null && l.height >= tallest.height * 0.6)
  return rivals.length > 0 ? rivals.reduce((a, b) => (b.height > a.height ? b : a)) : tallest
}

export function guessCover(raw: readonly OcrLine[]): CoverGuess {
  const lines = cleanLines(raw)
  const candidates = lines.filter((l) => !isNoise(l.text))
  if (candidates.length === 0) return { title: "", author: "", lines, titleIds: [], authorId: null }
  const tallest = titleAnchor(candidates)
  const author = candidates.length > 1 ? pickAuthor(candidates.filter((l) => l.id !== tallest.id || stripBy(l.text) !== null), tallest.height) : null
  const blocked = new Set(author ? [author.id] : [])
  const block = titleBlock(lines, tallest.id, blocked).filter((l) => l.id !== author?.id)
  return {
    title: block.map((l) => l.text).join(" "),
    author: author ? (stripBy(author.text) ?? author.text) : "",
    lines,
    titleIds: block.map((l) => l.id),
    authorId: author?.id ?? null,
  }
}

const sameText = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Tap-to-assign: adds a recognised line to a field, or takes it out again when it is already there. */
export function togglePart(value: string, part: string): string {
  const words = value.trim()
  if (words === "") return part
  if (sameText(words, part)) return ""
  const index = words.toLowerCase().indexOf(part.trim().toLowerCase())
  if (index >= 0) return `${words.slice(0, index)}${words.slice(index + part.trim().length)}`.replace(/\s+/g, " ").trim()
  return `${words} ${part}`
}

export const hasPart = (value: string, part: string): boolean => value.toLowerCase().includes(part.trim().toLowerCase())
