import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * `manifest.webmanifest` is a static file because both builds must serve it: a manifest route handler needs
 * `dynamic = "force-static"` in the static export, which Cache Components forbids in the server build. Its URLs are
 * relative, so the browser resolves them against the manifest's own address: `/` here, `/book-library/` in the demo.
 */
const MANIFEST = JSON.parse(readFileSync(join(process.cwd(), "src/app/manifest.webmanifest"), "utf8")) as {
  id: string
  name: string
  short_name: string
  start_url: string
  scope: string
  display: string
  background_color: string
  theme_color: string
  icons: { src: string; sizes: string; type: string; purpose: string }[]
  share_target: { action: string; method: string; enctype: string; params: { files: { name: string; accept: string[] }[] } }
}

/** Where the browser finds a manifest URL when the manifest is served at `<origin><base>/manifest.webmanifest`. */
const resolved = (url: string, base = "") => new URL(url, `https://codex.test${base}/manifest.webmanifest`).pathname

/** Width and height from a PNG's IHDR chunk; `path` is the icon's URL in the server build (vitest runs in `frontend/`). */
function pngSize(path: string): { width: number; height: number } {
  const bytes = readFileSync(join(process.cwd(), "public", path))
  expect(bytes.subarray(1, 4).toString("ascii"), `${path} is a PNG`).toBe("PNG")
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

describe("web app manifest", () => {
  it("installs as a standalone app named Codex, starting at the collection, in the paper colours", () => {
    expect(MANIFEST).toMatchObject({ name: "Codex", short_name: "Codex", display: "standalone" })
    expect(resolved(MANIFEST.start_url)).toBe("/")
    expect(resolved(MANIFEST.scope)).toBe("/")
    expect(MANIFEST.background_color).toBe("#f4ecdc")
    expect(MANIFEST.theme_color).toBe("#f4ecdc")
  })

  it("has the icons Chrome asks for (192 and 512 px PNG) and a maskable one, each as big as it says", () => {
    const any = MANIFEST.icons.filter((i) => i.purpose === "any" && i.type === "image/png").map((i) => i.sizes)
    expect(any).toEqual(expect.arrayContaining(["192x192", "512x512"]))
    expect(MANIFEST.icons.some((i) => i.purpose === "maskable" && i.sizes === "512x512")).toBe(true)
    for (const icon of MANIFEST.icons) {
      const [width, height] = icon.sizes.split("x").map(Number)
      expect(pngSize(resolved(icon.src)), icon.src).toEqual({ width, height })
    }
  })

  it("receives pictures shared from other apps (checked against the worker in features/add/photo/shared-image.test.ts)", () => {
    expect(MANIFEST.share_target).toMatchObject({ method: "POST", enctype: "multipart/form-data", params: { files: [{ accept: ["image/*"] }] } })
  })

  it("has only relative URLs, so the demo below its base path installs and receives shares too", () => {
    const urls = [MANIFEST.id, MANIFEST.start_url, MANIFEST.scope, MANIFEST.share_target.action, ...MANIFEST.icons.map((i) => i.src)]
    for (const url of urls) expect(url, url).not.toMatch(/^\/|^[a-z]+:/i)
    expect(resolved(MANIFEST.start_url, "/book-library")).toBe("/book-library/")
    expect(resolved(MANIFEST.share_target.action, "/book-library")).toBe("/book-library/share-target")
    expect(resolved(MANIFEST.icons[0].src, "/book-library")).toBe("/book-library/icons/codex-192.png")
  })
})
