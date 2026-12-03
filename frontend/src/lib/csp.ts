/**
 * The Content-Security-Policy of the server build: one static header, no nonce.
 *
 * A nonce would need a per-request proxy and make every page dynamic, which is incompatible with Cache Components and
 * partial prerendering (the static shell's scripts could not carry it). Hashes cannot cover the inline scripts either:
 * Next streams the page's data into inline scripts (`self.__next_f.push(...)`), different on every page. So scripts keep
 * `'unsafe-inline'`; what the policy still closes: injected or foreign script files, plugins, `<base>` and form
 * hijacking, framing by other sites, and, with `connect-src`, a script's way to send data to another site.
 *
 * What the app itself needs, and why (each line is pinned in `csp.test.ts`):
 * - `wasm-unsafe-eval`: the OCR engine (tesseract) and pdf.js decode with WebAssembly.
 * - `blob:` for workers/frames/connections: tesseract and pdf.js start workers from blobs, epub.js renders chapters in
 *   blob frames, the reader fetches the blob URLs of the archive it unpacked.
 * - `https:` images: provider covers (Open Library, Google Books, ...) are shown from their own hosts while a candidate
 *   is being chosen.
 */
export function contentSecurityPolicy({ dev }: { dev: boolean }): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // React reconstructs server stacks with eval while developing; production never needs it.
    "script-src": ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", "blob:", "data:"],
    "worker-src": ["'self'", "blob:"],
    "frame-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'self'"],
  }
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ")
}
