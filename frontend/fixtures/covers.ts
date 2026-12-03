/**
 * Generated cover art for fixtures: angular, foil-stamped SVG "covers" returned as
 * data URLs, so mocked books look real without any binary assets.
 */

const FOIL = "#e1c37a"
/** Room for the title between the two foil frames, in the 400-wide viewBox. */
export const TEXT_WIDTH = 290

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

/** Greedy word wrap on character count. */
export function wrapWords(text: string, maxChars: number, maxLines = 5): string[] {
  const lines: string[] = []
  let line = ""
  for (const word of text.split(/\s+/)) {
    if (line && (line + " " + word).length > maxChars) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(line)
  return lines.slice(0, maxLines)
}

function framePoints(inset: number, cut: number): string {
  const [l, t, r, b] = [inset, inset, 400 - inset, 600 - inset]
  return [
    [l + cut, t],
    [r - cut, t],
    [r, t + cut],
    [r, b - cut],
    [r - cut, b],
    [l + cut, b],
    [l, b - cut],
    [l, t + cut],
  ]
    .map((p) => p.join(","))
    .join(" ")
}

export function coverSvg(title: string, author: string, color: string): string {
  const lines = wrapWords(title, title.length > 28 ? 15 : 12)
  // Shrink until the longest line fits inside the inner frame (Georgia averages about 0.56em per character).
  const longest = Math.max(...lines.map((l) => l.length))
  const size = Math.min(lines.length > 3 ? 40 : 52, Math.floor(TEXT_WIDTH / (longest * 0.56)))
  const startY = 300 - ((lines.length - 1) * size * 1.15) / 2
  const tspans = lines
    .map((l, i) => `<text x="200" y="${startY + i * size * 1.15}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${size}" fill="url(#foil)">${escapeXml(l)}</text>`)
    .join("")
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600" width="400" height="600">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".85"/><stop offset=".45" stop-color="${color}"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></linearGradient>
<linearGradient id="foil" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9a7a2e"/><stop offset=".3" stop-color="#f3e2a9"/><stop offset=".6" stop-color="${FOIL}"/><stop offset="1" stop-color="#9a7a2e"/></linearGradient>
<pattern id="cloth" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 0h4M0 0v4" stroke="#fff" stroke-opacity=".05"/><path d="M2 0v4" stroke="#000" stroke-opacity=".07"/></pattern>
</defs>
<rect width="400" height="600" fill="${color}"/><rect width="400" height="600" fill="url(#bg)"/><rect width="400" height="600" fill="url(#cloth)"/>
<polygon points="${framePoints(26, 22)}" fill="none" stroke="${FOIL}" stroke-width="2" opacity=".9"/>
<polygon points="${framePoints(36, 14)}" fill="none" stroke="${FOIL}" stroke-width="1" opacity=".55"/>
<path d="M150 70h45M205 70h45" stroke="${FOIL}" stroke-width="1.5"/><path d="M200 63l7 7-7 7-7-7z" fill="${FOIL}"/>
${tspans}
<text x="200" y="520" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="19" letter-spacing="4" fill="${FOIL}" opacity=".92">${escapeXml(author.toUpperCase())}</text>
<path d="M150 548h45M205 548h45" stroke="${FOIL}" stroke-width="1.5"/><path d="M200 541l7 7-7 7-7-7z" fill="${FOIL}"/>
<rect x="0" y="0" width="16" height="600" fill="#000" opacity=".25"/><rect x="16" y="0" width="2" height="600" fill="#fff" opacity=".15"/>
</svg>`
}

function toBase64(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(svg))}`
}

export function decodeDataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } {
  const match = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(dataUrl)
  if (!match) throw new Error("not a data URL")
  const [, mime, base64, payload] = match
  const bytes = base64 ? Uint8Array.from(atob(payload), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(payload))
  return { mime, bytes }
}
