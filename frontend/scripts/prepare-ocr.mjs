// Self-hosts the OCR engine so scanning a cover works offline and never leaks pictures to a CDN:
//   public/ocr/worker.min.js, public/ocr/core/*.wasm.js   (copied from node_modules)
//   public/ocr/lang/{eng,deu}.traineddata.gz               (downloaded once, best effort)
// The browser falls back to the tesseract.js CDN defaults when a file is missing, so a failed download
// never breaks the build. Run by `npm run prepare:ocr` (also before dev, build and e2e).
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const out = join(root, "public", "ocr")
const nm = join(root, "node_modules")
const LANGS = ["eng", "deu"]
const LANG_URL = (lang) => `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${lang}@1.0.0/4.0.0_best_int/${lang}.traineddata.gz`
const CORES = ["tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"]

mkdirSync(join(out, "core"), { recursive: true })
mkdirSync(join(out, "lang"), { recursive: true })

const copyIfNewer = (from, to) => {
  if (!existsSync(from)) throw new Error(`missing ${from}; run npm install`)
  if (!existsSync(to) || statSync(from).mtimeMs > statSync(to).mtimeMs) copyFileSync(from, to)
}

copyIfNewer(join(nm, "tesseract.js", "dist", "worker.min.js"), join(out, "worker.min.js"))
for (const core of CORES) copyIfNewer(join(nm, "tesseract.js-core", core), join(out, "core", core))

for (const lang of LANGS) {
  const target = join(out, "lang", `${lang}.traineddata.gz`)
  if (existsSync(target) && statSync(target).size > 1_000_000) continue
  try {
    const res = await fetch(LANG_URL(lang), { signal: AbortSignal.timeout(60_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    writeFileSync(target, Buffer.from(await res.arrayBuffer()))
    console.log(`ocr: downloaded ${lang} language data`)
  } catch (error) {
    console.warn(`ocr: could not download ${lang} language data (${error.message}); the browser will use the CDN instead`)
  }
}
console.log("ocr: assets ready in public/ocr")
