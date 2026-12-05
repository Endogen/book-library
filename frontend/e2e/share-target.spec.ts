import type { Page } from "@playwright/test"
import { expect, test } from "./support/test"
import { coverPng, hydrated, requestsTo, tap } from "./support/add"

interface ShareTarget {
  action: string
  method: string
  enctype: string
  params: { files: { name: string; accept: string[] }[] }
}

/** The manifest the page links to, as the browser reads it when the app is installed. */
async function linkedManifest(page: Page): Promise<{ href: string; json: Record<string, unknown> & { start_url: string; share_target: ShareTarget; icons: { src: string; sizes: string; type: string }[] } }> {
  const href = await page.locator('head link[rel="manifest"]').evaluate((el) => (el as HTMLLinkElement).href)
  const res = await page.request.get(href)
  expect(res.status(), href).toBe(200)
  return { href, json: await res.json() }
}

/** A manifest's URLs are relative to the manifest itself, the way the browser reads them. */
const absolute = (url: string, manifestHref: string) => new URL(url, manifestHref).href

/** Resolves once the share target's worker runs for the share URL (the app registers it from every page). */
async function shareWorkerReady(page: Page) {
  await expect
    .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration(new URL("/share-target", location.href).href))?.active?.state ?? "none"), {
      timeout: 20_000,
    })
    .toBe("activated")
}

/**
 * What Android does when a picture is shared to the installed Codex: a POST navigation of `multipart/form-data` to the
 * manifest's `share_target.action`, the file in the field the manifest names. A real form in the page does exactly that,
 * so the request meets the service worker the way a share does (an API request from the test would bypass it).
 */
async function shareToCodex(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  const { href, json } = await linkedManifest(page)
  const target = { ...json.share_target, action: absolute(json.share_target.action, href) }
  await page.evaluate(
    ({ action, method, enctype, field }) => {
      const form = Object.assign(document.createElement("form"), { id: "os-share", action, method, enctype })
      form.append(Object.assign(document.createElement("input"), { type: "file", name: field }))
      document.body.append(form)
    },
    { action: target.action, method: target.method, enctype: target.enctype, field: target.params.files[0].name },
  )
  await page.locator("#os-share input").setInputFiles(file)
  await page.locator("#os-share").evaluate((form: HTMLFormElement) => form.submit())
}

/** Share targets are delivered by a service worker; a browser without them (Playwright's WebKit on Windows) cannot receive one. */
async function skipWithoutServiceWorkers(page: Page) {
  const supported = await page.evaluate(() => "serviceWorker" in navigator)
  test.skip(!supported, "this browser has no service workers, so it cannot receive a share (Android Chrome is where share targets exist)")
}

test.describe("installable app", () => {
  test("the page links a manifest Chrome can install: standalone, start page, 192 and 512 px icons that load", async ({ page, mock }) => {
    void mock
    await page.goto("/")
    const { href, json } = await linkedManifest(page)
    expect(json).toMatchObject({ name: "Codex", short_name: "Codex", display: "standalone" })
    expect(new URL(absolute(json.start_url, href)).pathname).toBe("/")
    expect(new URL(absolute(json.share_target.action, href)).pathname).toBe("/share-target")
    const sizes = json.icons.filter((i) => i.type === "image/png").map((i) => i.sizes)
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]))
    for (const icon of json.icons) {
      const res = await page.request.get(absolute(icon.src, href))
      expect(res.status(), icon.src).toBe(200)
      expect(res.headers()["content-type"], icon.src).toBe("image/png")
    }
    expect(json.share_target).toMatchObject({ method: "POST", enctype: "multipart/form-data", params: { files: [{ name: "image", accept: ["image/*"] }] } })
  })
})

/**
 * Opens the app as the owner (or a visitor) with the share target's worker running, ready to receive a share. Any page
 * registers the worker; `/add` is a light one (the collection page has a hydration flake of its own, the "Updating" dot).
 */
async function readyToShare(page: Page) {
  await page.goto("/add")
  await hydrated(page)
  await skipWithoutServiceWorkers(page)
  await shareWorkerReady(page)
}

const sharedJpeg = async (page: Page) => ({ name: "scan.jpg", mimeType: "image/jpeg", buffer: await coverPng(page, "PIRANESI", "Susanna Clarke", "A NOVEL", "image/jpeg") })

/** The chooser the share lands on, with the picture shown (900 px wide, as drawn by `coverPng`). */
async function expectChooser(page: Page) {
  await expect(page).toHaveURL((url) => url.pathname === "/add/shared" && url.searchParams.get("shared") === "1")
  await expect(page.getByRole("heading", { name: "What is this picture for?" })).toBeVisible()
  const preview = page.getByTestId("shared-preview")
  await expect(preview).toBeVisible()
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(900)
}

test.describe("pictures shared from other apps (share target)", () => {
  test.setTimeout(120_000)

  test("a shared JPEG lands on the chooser; 'Add a book from this photo' opens add-by-photo with it, which reads it", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await readyToShare(page)
    await shareToCodex(page, await sharedJpeg(page))

    await expectChooser(page)
    // The worker only answered the share: the page it opened runs without one, so nothing stands between it and its requests.
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull()
    await expect(page.getByRole("link", { name: /^Use as the cover of / }).first()).toBeVisible()

    await tap(page.getByRole("link", { name: "Add a book from this photo" }))
    await expect(page).toHaveURL((url) => url.pathname === "/add/photo" && url.searchParams.get("step") === "read" && !url.searchParams.has("shared"))
    const preview = page.getByTestId("photo-preview")
    await expect(preview).toBeVisible()
    await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(900)
    await expect(page.getByTestId("read-title")).toHaveValue(/piranesi/i, { timeout: 90_000 })

    // Taken once: a reload starts the flow over like any other reload (the picture lived in memory).
    await page.reload()
    await hydrated(page)
    await expect(page.getByRole("heading", { name: "Photograph the cover" })).toBeVisible()
    expect(problems).toEqual([])
  })

  test("'Use as the cover of a book I own': find the book, its cover editor opens with the picture, Save makes it the cover", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await readyToShare(page)
    await shareToCodex(page, await sharedJpeg(page))
    await expectChooser(page)

    // type=search: WebKit only reaches React's onChange with real key presses.
    await page.getByLabel("Find the book").pressSequentially("Piranesi")
    await tap(page.getByRole("link", { name: "Use as the cover of Piranesi" }))

    await expect(page).toHaveURL((url) => url.pathname === "/books/b06/edit" && !url.searchParams.has("shared"))
    const editor = page.getByRole("dialog", { name: "Straighten and crop the cover" })
    await expect(editor).toBeVisible()
    await editor.getByRole("button", { name: "Rotate right" }).click()
    await editor.getByRole("button", { name: "Use this cover" }).click()
    await expect(editor).toBeHidden()
    await expect(page.getByTestId("cover-status")).toContainText("cover.jpg will be uploaded when you save")

    await tap(page.getByRole("button", { name: "Save changes" }))
    // Only the cover changed: the edit page uploads it as the book's cover and sends no other change.
    await expect.poll(() => requestsTo(mock.requests, "POST /api/v1/books/b06/cover").length, { timeout: 20_000 }).toBe(1)
    await expect(page).toHaveURL((url) => url.pathname === "/books/b06")
    expect(requestsTo(mock.requests, "PATCH /api/v1/books/b06")).toHaveLength(0)
    expect(problems).toEqual([])
  })

  test("a visitor who shares is asked to sign in first and then finds the picture waiting", async ({ page, mock }) => {
    await readyToShare(page)
    await shareToCodex(page, await sharedJpeg(page))

    await expect(page).toHaveURL((url) => url.pathname === "/login" && url.searchParams.get("next") === "/add/shared?shared=1")
    await hydrated(page)
    void mock
    await page.getByLabel("Password", { exact: true }).fill("codex")
    await page.getByRole("button", { name: "Unlock" }).click()
    await expectChooser(page)
  })

  test("a share that carries no picture lands on the chooser, which says so", async ({ page, mock }) => {
    mock.session.authed = true
    await readyToShare(page)
    await shareToCodex(page, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a picture") })

    await expect(page).toHaveURL((url) => url.pathname === "/add/shared" && url.searchParams.get("shared") === "none")
    await expect(page.getByTestId("shared-missing")).toContainText(/carried no picture/)
    await expect(page.getByRole("link", { name: "Photograph a cover" })).toBeVisible()
  })
})
