// Self-hosts the data pdf.js loads at run time (fonts for unembedded standard fonts, CMaps for CJK text,
// wasm decoders for JPEG 2000, JBIG2 and ICC colour): public/pdfjs/{standard_fonts,cmaps,wasm,iccs}.
// Copied from node_modules, so nothing is committed; the reader still opens PDFs when a folder is missing.
import { cpSync, existsSync, mkdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const from = join(root, "node_modules", "pdfjs-dist")
const out = join(root, "public", "pdfjs")
if (!existsSync(from)) {
  console.warn("pdfjs: node_modules/pdfjs-dist not found; skipping")
  process.exit(0)
}
mkdirSync(out, { recursive: true })
for (const dir of ["standard_fonts", "cmaps", "wasm", "iccs"]) {
  if (existsSync(join(from, dir))) cpSync(join(from, dir), join(out, dir), { recursive: true, force: false })
}
console.log("pdfjs: assets ready in public/pdfjs")
