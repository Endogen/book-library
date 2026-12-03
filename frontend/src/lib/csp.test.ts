import { describe, expect, it } from "vitest"
import { contentSecurityPolicy } from "./csp"

/** The policy as a map: directive name to its sources. */
function parse(policy: string): Record<string, string[]> {
  return Object.fromEntries(policy.split(";").map((d) => d.trim().split(/\s+/)).filter((p) => p[0]).map(([name, ...sources]) => [name, sources]))
}

describe("contentSecurityPolicy", () => {
  const prod = parse(contentSecurityPolicy({ dev: false }))

  it("starts from nothing but this site", () => {
    expect(prod["default-src"]).toEqual(["'self'"])
  })

  it("allows no plugins, no foreign base address, no foreign form targets and no framing from other sites", () => {
    expect(prod["object-src"]).toEqual(["'none'"])
    expect(prod["base-uri"]).toEqual(["'self'"])
    expect(prod["form-action"]).toEqual(["'self'"])
    expect(prod["frame-ancestors"]).toEqual(["'self'"])
  })

  it("lets scripts come from this site only, with WebAssembly for OCR and pdf.js but never eval, in production", () => {
    expect(prod["script-src"]).toEqual(expect.arrayContaining(["'self'", "'wasm-unsafe-eval'"]))
    expect(prod["script-src"]).not.toContain("'unsafe-eval'")
    expect(prod["script-src"].some((s) => /^(https?:|\*)/.test(s))).toBe(false)
  })

  it("sends no data to any other site by script: requests go to this site, the books' own blobs and data URLs", () => {
    expect(prod["connect-src"]).toEqual(["'self'", "blob:", "data:"])
  })

  it("lets workers and reader frames come from this site and from blobs the app itself makes (OCR, pdf.js, EPUB)", () => {
    expect(prod["worker-src"]).toEqual(["'self'", "blob:"])
    expect(prod["frame-src"]).toEqual(["'self'", "blob:"])
  })

  it("shows covers from this site, previews from the camera and pickers, and the providers' https covers", () => {
    expect(prod["img-src"]).toEqual(["'self'", "data:", "blob:", "https:"])
  })

  it("keeps fonts to this site and inline styles allowed (the page ships style attributes)", () => {
    expect(prod["font-src"]).toEqual(["'self'", "data:"])
    expect(prod["style-src"]).toEqual(["'self'", "'unsafe-inline'"])
  })

  it("needs eval only while developing (React's debugging), nowhere else", () => {
    const dev = parse(contentSecurityPolicy({ dev: true }))
    expect(dev["script-src"]).toContain("'unsafe-eval'")
    expect({ ...dev, "script-src": prod["script-src"] }).toEqual(prod)
  })

  it("is one header line", () => {
    expect(contentSecurityPolicy({ dev: false })).not.toMatch(/[\r\n]/)
  })
})
