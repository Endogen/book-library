// Draws the installed app's icons (public/icons/*.png, named by src/app/manifest.webmanifest) from the tab icon, src/app/icon.svg.
// Run again after changing the mark:  node scripts/make-app-icons.mjs   (uses Playwright's Chromium; the PNGs are committed)
//   codex-192.png, codex-512.png   purpose "any": the mark on a transparent ground, as the tab shows it
//   codex-maskable-512.png         purpose "maskable": parchment to the edges, the mark inside the safe zone (a circle of
//                                  80% of the width), so any launcher shape (circle, squircle, square) keeps all of it
import { mkdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"

const root = fileURLToPath(new URL("..", import.meta.url))
const svg = `data:image/svg+xml;base64,${readFileSync(`${root}src/app/icon.svg`).toString("base64")}`
const PARCHMENT = "#f4ecdc"
// The mark spans 18 x 22 of the icon's 28 x 28 box, centred: its half-diagonal is 14.2 units. The safe circle's radius is
// 40% of the width, so a 512 px icon draws the 28-unit box at 512 * 0.4 / 14.2 units ~ 14.4 px per unit (403 px).
const MASKABLE_SCALE = 0.4 / 14.2

const icons = [
  { file: "codex-192.png", size: 192, background: "transparent", box: 192 },
  { file: "codex-512.png", size: 512, background: "transparent", box: 512 },
  { file: "codex-maskable-512.png", size: 512, background: PARCHMENT, box: Math.floor(512 * 28 * MASKABLE_SCALE) },
]

mkdirSync(`${root}public/icons`, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 1 })
for (const { file, size, background, box } of icons) {
  await page.setContent(
    `<body style="margin:0"><div id="icon" style="width:${size}px;height:${size}px;display:grid;place-items:center;background:${background}">` +
      `<img src="${svg}" width="${box}" height="${box}" alt=""></div></body>`,
  )
  await page.locator("#icon img").evaluate((img) => img.decode())
  await page.locator("#icon").screenshot({ path: `${root}public/icons/${file}`, omitBackground: true })
  console.log(`public/icons/${file}`)
}
await browser.close()
