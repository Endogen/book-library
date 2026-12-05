import type { Page } from "@playwright/test"
import { openAdd, requestsTo, tap } from "./support/add"
import { expect, test } from "./support/test"

/** Where the cover sits in the test photo, as fractions of it: leaning, wider at the bottom, like a phone photo. */
const COVER = [
  { x: 0.32, y: 0.06 },
  { x: 0.6, y: 0.1 },
  { x: 0.68, y: 0.95 },
  { x: 0.24, y: 0.9 },
]

/** A 600 x 400 photo: a grey table with a red cover photographed at an angle. */
const skewedPhoto = (page: Page) =>
  page.evaluate(async (cover) => {
    const canvas = document.createElement("canvas")
    canvas.width = 600
    canvas.height = 400
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = "#808080"
    ctx.fillRect(0, 0, 600, 400)
    ctx.fillStyle = "#dc1414"
    ctx.beginPath()
    cover.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * 600, p.y * 400) : ctx.lineTo(p.x * 600, p.y * 400)))
    ctx.closePath()
    ctx.fill()
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/png"))
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  }, COVER)

/** Share of red pixels in the editor's preview, and its shape. */
const readPreview = (page: Page) =>
  page.getByRole("img", { name: "Cover preview" }).evaluate(async (img: HTMLImageElement) => {
    // the preview is replaced while the edit settles: an image that is already gone reads as "not yet"
    if (!(await img.decode().then(() => true, () => false))) return { red: 0, portrait: false }
    const canvas = document.createElement("canvas")
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext("2d")!
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let red = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] > 170 && data[i + 1] < 90 && data[i + 2] < 90) red++
    return { red: red / (data.length / 4), portrait: img.naturalHeight > img.naturalWidth }
  })

async function openStraighten(page: Page) {
  await openAdd(page, "/books/b01/edit")
  await page.getByTestId("cover-file-input").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(await skewedPhoto(page)) })
  await tap(page.getByRole("button", { name: "Crop or rotate" }))
  const dialog = page.getByRole("dialog", { name: "Straighten and crop the cover" })
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Straighten corners" }).click()
  await expect(page.getByRole("dialog", { name: "Find the cover's corners" })).toBeVisible()
  const photo = page.getByRole("img", { name: "The photo to straighten" })
  await expect(photo).toBeVisible()
  return photo
}

/** Drags handle `index` onto `to` (fractions of the photo). */
async function dragCorner(page: Page, index: number, to: { x: number; y: number }) {
  const box = (await page.getByRole("img", { name: "The photo to straighten" }).boundingBox())!
  const handle = (await page.locator(`[data-corner="${index}"]`).boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + to.x * box.width, box.y + to.y * box.height, { steps: 6 })
  await page.mouse.up()
}

test.describe("straightening a photographed cover", () => {
  test("four corners on the cover flatten it into a clean rectangle, then it is saved", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await openStraighten(page)
    for (const [index, corner] of COVER.entries()) await dragCorner(page, index, corner)
    await page.getByRole("button", { name: "Straighten", exact: true }).click()

    const dialog = page.getByRole("dialog", { name: "Straighten and crop the cover" })
    await expect(dialog.getByRole("button", { name: "Straighten corners" })).toHaveAttribute("aria-pressed", "true")
    await expect.poll(() => readPreview(page), { message: "the preview is all cover, upright" }).toMatchObject({ red: expect.any(Number), portrait: true })
    expect((await readPreview(page)).red).toBeGreaterThan(0.9)

    await dialog.getByRole("button", { name: "Use this cover" }).click()
    await expect(page.getByTestId("cover-status")).toBeVisible()
    await tap(page.getByRole("button", { name: "Save changes" }))
    await expect(page).toHaveURL(/\/books\/b01$/)
    expect(requestsTo(mock.requests, "POST /api/v1/books/b01/cover")).toHaveLength(1)
    expect(problems).toEqual([])
  })

  test("crossed corners are refused, and a focused handle moves with the arrow keys", async ({ page, mock }) => {
    mock.session.authed = true
    await openStraighten(page)
    await dragCorner(page, 0, { x: 0.98, y: 0.4 }) // top-left dragged past top-right (not onto it: handles would overlap)
    await expect(page.getByRole("alert")).toContainText("The corners cross")
    await expect(page.getByRole("button", { name: "Straighten", exact: true })).toBeDisabled()

    await dragCorner(page, 0, { x: 0.1, y: 0.1 })
    await expect(page.getByRole("button", { name: "Straighten", exact: true })).toBeEnabled()
    const handle = page.getByRole("button", { name: "Top-left corner" })
    const before = await handle.evaluate((el) => parseFloat((el as HTMLElement).style.left))
    await handle.focus()
    await page.keyboard.press("Shift+ArrowRight")
    await expect.poll(() => handle.evaluate((el) => parseFloat((el as HTMLElement).style.left))).toBeCloseTo(before + 5, 1)
  })
})
