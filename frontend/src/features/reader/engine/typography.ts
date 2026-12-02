/** Typography as CSS custom properties, shared by the live pages, the hidden measuring box and the EPUB shadow roots. */
import { THEMES, type ReaderFamily, type ReaderPrefs } from "./prefs"

const FAMILY_STACK: Record<ReaderFamily, string> = {
  serif: 'var(--font-fraunces), "Iowan Old Style", "Palatino Linotype", Georgia, serif',
  sans: 'var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif',
  easy: 'var(--font-atkinson), "Atkinson Hyperlegible", "Trebuchet MS", Verdana, sans-serif',
}

/** Wider letter and word spacing and ragged-right text help dyslexic readers. */
const FAMILY_EXTRAS: Record<ReaderFamily, { letter: string; word: string; align: string }> = {
  serif: { letter: "0em", word: "0em", align: "justify" },
  sans: { letter: "0em", word: "0em", align: "justify" },
  easy: { letter: "0.035em", word: "0.14em", align: "left" },
}

export function typographyVars(prefs: ReaderPrefs): Record<string, string> {
  const t = THEMES[prefs.theme]
  const extra = FAMILY_EXTRAS[prefs.family]
  return {
    "--rd-size": `${prefs.fontSize}px`,
    "--rd-lh": String(prefs.family === "easy" ? Math.max(prefs.lineHeight, 1.75) : prefs.lineHeight),
    "--rd-font": FAMILY_STACK[prefs.family],
    "--rd-letter": extra.letter,
    "--rd-word": extra.word,
    "--rd-align": extra.align,
    "--rd-ink": t.ink,
    "--rd-muted": t.muted,
    "--rd-rule": t.rule,
    "--rd-accent": t.accent,
    "--rd-page": t.page,
    "--rd-desk": t.desk,
    "--rd-mark": t.mark,
  }
}

/** Justified text on a narrow page opens ugly rivers between words, so small pages stay ragged-right. */
export const NARROW_PAGE = 440
export const alignFor = (pageWidth: number): Record<string, string> => (pageWidth < NARROW_PAGE ? { "--rd-align": "left" } : {})

export function applyVars(el: HTMLElement, vars: Record<string, string>): void {
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v)
}

/** Stable key of everything that changes where lines and pages break. */
export function layoutKey(prefs: ReaderPrefs, page: { width: number; height: number }, pad: { x: number; y: number }): string {
  return [prefs.fontSize, prefs.family, prefs.lineHeight, page.width, page.height, pad.x, pad.y].join("|")
}

/** Page margins as a share of the sheet, like a printed book. */
export function padFor(page: { width: number; height: number }): { x: number; y: number } {
  return { x: Math.round(page.width * 0.1), y: Math.round(page.height * 0.075) }
}
