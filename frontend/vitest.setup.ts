import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach, vi } from "vitest"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  if (typeof window !== "undefined") window.localStorage.clear()
})

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}

// jsdom lacks these browser APIs that Base UI / motion / cmdk rely on.
function fillDomGaps() {
  if (!window.matchMedia) {
    window.matchMedia = (query: string): MediaQueryList =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }) as MediaQueryList
  }
  window.ResizeObserver ??= NoopObserver as unknown as typeof ResizeObserver
  window.IntersectionObserver ??= NoopObserver as unknown as typeof IntersectionObserver
  Element.prototype.scrollIntoView ??= () => undefined
}

// A file can opt into `// @vitest-environment node` (Node's own Request/FormData/File, e.g. the share target's worker); it has no DOM.
if (typeof window !== "undefined") fillDomGaps()
