/** Text measuring for SVG chart layout. Charts only need an estimate for margins and label thinning, not a real measurement. */

/** Rough text width (Geist at `size` px). */
export const textWidth = (text: string, size = 11): number => text.length * size * 0.56

/** Truncates `text` to fit `maxPx`, adding an ellipsis. */
export function fitText(text: string, maxPx: number, size = 11): string {
  const max = Math.max(1, Math.floor(maxPx / (size * 0.56)))
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1))}…`
}
