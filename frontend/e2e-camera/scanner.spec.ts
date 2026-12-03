import { expect, test } from "../e2e/support/test"
import { hydrated } from "../e2e/support/add"
import { CAMERA_CODE } from "./fake-video"

/**
 * Chromium's fake camera films a barcode (see fake-video.ts). These tests prove the real chain:
 * getUserMedia -> <video> -> frame grab -> ZXing -> wizard.
 */
test.describe("live barcode scanner with a fake camera", () => {
  test("opens the rear camera, reads the barcode and goes to the result", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await page.goto("/add/barcode")
    await hydrated(page)
    // Phones start on the camera tab.
    await expect(page.getByRole("tab", { name: "Camera" })).toHaveAttribute("aria-selected", "true")
    await expect(page).toHaveURL(/step=result&code=/, { timeout: 30_000 })
    expect(new URL(page.url()).searchParams.get("code")).toBe(CAMERA_CODE)
    await expect(page.getByTestId("preview-title")).toHaveText("Piranesi")
    expect(problems).toEqual([])
  })

  test("batch mode keeps scanning and does not queue the same barcode twice in a row", async ({ page, mock }) => {
    mock.session.authed = true
    await page.clock.install() // time still flows; it lets the test run the scanner's own clock forward below
    await page.goto("/add/barcode?mode=batch")
    await hydrated(page)
    const tray = page.getByTestId("batch-tray")
    await expect(tray.getByTestId("batch-item")).toHaveCount(1, { timeout: 30_000 })
    // The barcode stays in front of the camera. Run the scan loop's clock (a decode every 120ms, a 2.5s cooldown) past the
    // cooldown: if the dedupe were broken, the same code would be queued again by now.
    await page.clock.runFor(4000)
    await expect(tray.getByTestId("batch-item")).toHaveCount(1)
    await expect(page.getByTestId("scanner")).toHaveAttribute("data-status", "live")
  })

  test("the scanner stays warm: back to scan from a result shows live video again at once", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/add/barcode")
    await hydrated(page)
    await expect(page).toHaveURL(/step=result/, { timeout: 30_000 })
    await page.getByRole("button", { name: "Back" }).click()
    await expect(page).not.toHaveURL(/step=result/)
    await expect(page.getByTestId("scanner")).toHaveAttribute("data-status", "live", { timeout: 3000 })
  })

  test("photo capture uses the live camera and hands the picture to the reader", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/add/photo")
    await hydrated(page)
    await page.getByRole("button", { name: /Use the camera on this screen/ }).click()
    const live = page.getByTestId("live-capture")
    await expect(live.getByRole("button", { name: "Take the photo" })).toBeEnabled({ timeout: 15_000 })
    await live.getByRole("button", { name: "Take the photo" }).click()
    await expect(page).toHaveURL(/step=read/)
    await expect(page.getByTestId("photo-preview")).toBeVisible()
  })
})
