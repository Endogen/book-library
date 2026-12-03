import { expect, test } from "./support/test"

/** The tab icon is Codex's own book mark, not the framework default. */
test("the page declares Codex's icons and they load as images", async ({ page, mock, request }) => {
  void mock
  await page.goto("/")
  const hrefs = await page.locator('head link[rel~="icon"], head link[rel="apple-touch-icon"]').evaluateAll((els) => els.map((el) => ({ rel: el.getAttribute("rel"), href: (el as HTMLLinkElement).href, type: el.getAttribute("type") })))
  expect(hrefs.length, "icon links in <head>").toBeGreaterThanOrEqual(2)
  expect(hrefs.some((h) => h.rel === "apple-touch-icon")).toBe(true)
  for (const { href } of hrefs) {
    const res = await request.get(href)
    expect(res.status(), href).toBe(200)
    expect(res.headers()["content-type"], href).toMatch(/^image\//)
  }
  const svg = hrefs.find((h) => h.type === "image/svg+xml")
  expect(svg, "an SVG icon").toBeTruthy()
  expect(await (await request.get(svg!.href)).text(), "the Codex book mark (oxblood cover)").toContain("#6e1f2a")
})
