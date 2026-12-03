import { render } from "@testing-library/react"
import { act } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_PREFS } from "../engine/prefs"
import type { Layout } from "./types"

interface Deferred {
  promise: Promise<void>
  resolve: () => void
}
function deferred(): Deferred {
  let resolve = () => undefined as void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

/** What the fake pdf.js does, tweaked per test. */
const fake = vi.hoisted(() => ({
  renders: [] as Deferred[],
  failPagesFrom: Number.POSITIVE_INFINITY, // getPage(n) rejects for n >= this
  destroy: undefined as unknown as ReturnType<typeof import("vitest").vi.fn>,
}))

vi.mock("pdfjs-dist", () => {
  const page = () => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 150 * scale }),
    cleanup: () => undefined,
    getTextContent: () => Promise.resolve({ items: [{ str: "needle", transform: [1, 0, 0, 1, 0, 0], width: 10, height: 10 }] }),
    render: () => {
      const d = deferred()
      fake.renders.push(d)
      return { promise: d.promise }
    },
  })
  const doc = {
    numPages: 3,
    getPage: (n: number) => (n >= fake.failPagesFrom ? Promise.reject(new Error("no such page")) : Promise.resolve(page())),
    getOutline: () => Promise.resolve(null),
  }
  return {
    GlobalWorkerOptions: { workerPort: {} },
    getDocument: () => ({ promise: Promise.resolve(doc), destroy: fake.destroy }),
  }
})

import { PdfSource } from "./pdf-source"

const layout = (width: number): Layout => ({ page: { width, height: width * 1.5 }, pad: { x: 0, y: 0 }, prefs: DEFAULT_PREFS, dpr: 1 })

/** Lets pending promise callbacks (not timers) run. */
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))))

beforeEach(() => {
  fake.renders = []
  fake.failPagesFrom = Number.POSITIVE_INFINITY
  fake.destroy = vi.fn()
})

describe("PdfSource.open", () => {
  it("destroys the loading task when the first page cannot be read", async () => {
    fake.failPagesFrom = 1
    await expect(PdfSource.open("/x.pdf")).rejects.toThrow("no such page")
    expect(fake.destroy).toHaveBeenCalledTimes(1)
  })
})

describe("PdfSource.bitmap", () => {
  it("keeps the newer in-flight render when a stale one finishes (no duplicate renders)", async () => {
    const source = await PdfSource.open("/x.pdf")
    source.configure(layout(200))
    void source.bitmap(0) // old layout, render #0 pending
    await settle()
    source.configure(layout(300))
    const fresh = source.bitmap(0) // new layout, render #1 pending
    await settle()
    expect(fake.renders).toHaveLength(2)

    fake.renders[0].resolve() // the stale task finishes first
    await settle()
    const again = source.bitmap(0) // must join the fresh render, not start a third
    await settle()
    expect(fake.renders).toHaveLength(2)

    fake.renders[1].resolve()
    expect(await again).toBe(await fresh)
    source.dispose()
  })
})

describe("PdfSource page highlights", () => {
  it("survives a page that cannot be read while highlighting a search", async () => {
    const source = await PdfSource.open("/x.pdf")
    source.configure(layout(200))
    fake.failPagesFrom = 0
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => unhandled.push(reason)
    process.on("unhandledRejection", onUnhandled)
    try {
      render(<>{source.renderPage(0, "needle")}</>)
      await settle()
      await settle()
    } finally {
      process.off("unhandledRejection", onUnhandled)
    }
    expect(unhandled).toEqual([])
    source.dispose()
  })
})
