import type { Locator, Page } from "@playwright/test"
import { expect } from "./test"

/** Server HTML is visible before React attaches; wait for the flag set by <Providers>. */
export const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

/** Opens a wizard route as the signed-in owner and waits for hydration. */
export async function openAdd(page: Page, path: string) {
  await page.goto(path)
  await hydrated(page)
}

/** Types an ISBN on the "Type or paste" tab (phones open on the camera tab first). */
export async function typeBarcode(page: Page, code: string) {
  await page.getByRole("tab", { name: "Type or paste" }).click()
  await page.getByLabel("ISBN or barcode number").fill(code)
}

export async function lookUp(page: Page, code: string) {
  await typeBarcode(page, code)
  await page.getByRole("button", { name: "Look it up" }).click()
}

/** A cover-like PNG (or, with `type`, JPEG) drawn in the page: dark ground, big title, smaller author, like a real jacket. */
export async function coverPng(page: Page, title: string, author: string, tagline = "A NOVEL", type: "image/png" | "image/jpeg" = "image/png"): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ title, author, tagline, type }) => {
      const canvas = document.createElement("canvas")
      canvas.width = 900
      canvas.height = 1350
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
      ctx.fillStyle = "#1d2a4d"
      ctx.fillRect(0, 0, 900, 1350)
      ctx.fillStyle = "#f4ecd8"
      ctx.textAlign = "center"
      // Linux CI has no Georgia; its serif fallback is wider and thinner, so every line is bold and squeezed to fit (maxWidth).
      const serif = "Georgia, 'DejaVu Serif', 'Liberation Serif', serif"
      ctx.font = `bold 64px ${serif}`
      ctx.fillText(tagline, 450, 200, 800)
      ctx.font = `bold 150px ${serif}`
      ctx.fillText(title, 450, 640, 820)
      ctx.font = `bold 88px ${serif}`
      ctx.fillText(author, 450, 1180, 820)
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b as Blob), type, 0.9))
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let binary = ""
      for (const b of bytes) binary += String.fromCharCode(b)
      return btoa(binary)
    },
    { title, author, tagline, type },
  )
  return Buffer.from(base64, "base64")
}

/** Scrolls an element into view and clicks it (sticky bars cover things on phones). */
export async function tap(locator: Locator) {
  await locator.scrollIntoViewIfNeeded()
  await locator.click()
}

/** Requests the page made to the mock, filtered by "METHOD /path". */
export const requestsTo = (requests: string[], prefix: string) => requests.filter((r) => r.startsWith(prefix))
