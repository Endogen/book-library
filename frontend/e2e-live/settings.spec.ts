import { request, test, type Page } from "@playwright/test"
import { apiFor, expect, hydrated, LIVE, signIn, stamp } from "./support"

/** Settings against a REAL backend: provider rules, write-only secrets, API tokens and the connect guide. */

interface ProviderRow {
  key: string
  enabled: boolean
  is_default: boolean
  configured: boolean
  has_secrets: Record<string, boolean>
  config: Record<string, string>
}

const card = (page: Page, name: string) => page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) })

test.describe("settings (real backend)", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("makes another provider the default, and the default cannot be switched off", async ({ page }) => {
    const api = await apiFor(LIVE.a)
    const providers = async () => (await (await api.get("/api/v1/providers")).json()) as ProviderRow[]
    const original = (await providers()).find((p) => p.is_default)!.key
    try {
      await page.goto("/settings?tab=providers")
      await hydrated(page)
      const google = card(page, "Google Books")
      await expect(google).toBeVisible()
      await google.getByRole("radio").click()
      await expect.poll(async () => (await providers()).find((p) => p.is_default)?.key).toBe("googlebooks")
      await expect(google.getByRole("radio")).toBeChecked()

      // The rule is explained in the UI and enforced there: the default's switch is disabled.
      await expect(google.getByRole("switch", { name: "Enable Google Books" })).toBeDisabled()
      const res = await api.put("/api/v1/providers/googlebooks", { data: { enabled: false } })
      expect(res.status()).toBe(422)
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("default_required")
    } finally {
      await api.put(`/api/v1/providers/${original}`, { data: { is_default: true } })
      await api.dispose()
    }
  })

  test("an unconfigured provider cannot be enabled or made default", async ({ page }) => {
    await page.goto("/settings?tab=providers")
    await hydrated(page)
    const amazon = card(page, "Amazon")
    await expect(amazon.getByRole("switch", { name: "Enable Amazon" })).toBeDisabled()
    await expect(amazon.getByRole("radio")).toBeDisabled()
    await expect(amazon.getByText(/add the required credentials/i)).toBeVisible()
  })

  test("saves credentials and never shows the secret again", async ({ page }) => {
    const api = await apiFor(LIVE.a)
    const accessKey = `AKIA-${stamp()}-ACCESS`
    const secretKey = `SECRET-${stamp()}-VALUE`
    const seen: string[] = []
    page.on("response", async (r) => {
      if (r.url().includes("/api/v1/providers")) seen.push(await r.text().catch(() => ""))
    })
    try {
      await page.goto("/settings?tab=providers")
      await hydrated(page)
      const amazon = card(page, "Amazon")
      await amazon.getByRole("button", { name: /credentials and connection/i }).click()
      // A required field left empty blocks the save and names the field.
      await amazon.getByLabel("Access key").fill(accessKey)
      await amazon.getByRole("button", { name: "Save credentials" }).click()
      await expect(amazon.getByRole("alert").first()).toContainText(/required/i)

      await amazon.getByLabel("Secret key").fill(secretKey)
      await amazon.getByLabel("Partner").fill("e2e-tag-21")
      await amazon.getByRole("button", { name: "Save credentials" }).click()

      // Saved: the form came back blank with "saved" markers, and the provider reports it is configured.
      await expect(amazon.getByLabel("Access key")).toHaveAttribute("placeholder", "••• saved")
      await expect(amazon.getByLabel("Access key")).toHaveValue("")
      await expect(amazon.getByLabel("Secret key")).toHaveValue("")
      await expect(amazon.getByLabel("Partner")).toHaveValue("e2e-tag-21")
      await expect.poll(async () => ((await (await api.get("/api/v1/providers")).json()) as ProviderRow[]).find((p) => p.key === "amazon")?.configured).toBe(true)

      await page.reload()
      await hydrated(page)
      const html = await page.content()
      expect(html).not.toContain(accessKey)
      expect(html).not.toContain(secretKey)
      const listed = JSON.stringify(await (await api.get("/api/v1/providers")).json())
      expect(listed).not.toContain(accessKey)
      expect(listed).not.toContain(secretKey)
      expect(seen.join("\n")).not.toContain(secretKey)
    } finally {
      await api.put("/api/v1/providers/amazon", { data: { config: { access_key: null, secret_key: null, partner_tag: null } } })
      await api.dispose()
    }
  })

  test("creates an API token, uses it, and revokes it", async ({ page }) => {
    const api = await apiFor(LIVE.a)
    const name = `e2e ${stamp()}`
    await page.goto("/settings?tab=api")
    await hydrated(page)
    await page.getByLabel("Token name").fill(name)
    await page.getByRole("button", { name: "Create token" }).click()

    const dialog = page.getByRole("dialog", { name: /copy your new token now/i })
    await expect(dialog).toBeVisible()
    const token = await dialog.getByRole("textbox").inputValue()
    expect(token.length).toBeGreaterThan(20)

    // The token works on its own (no cookie).
    const bearer = await request.newContext({ baseURL: LIVE.a })
    const authed = async () => ((await (await bearer.get("/api/v1/auth/me", { headers: { authorization: `Bearer ${token}` } })).json()) as { authenticated: boolean }).authenticated
    expect(await authed()).toBe(true)

    // Hand it to the connect guide and run the live connection test.
    await dialog.getByRole("button", { name: /use it in the connect guide/i }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole("button", { name: "Test the connection" }).click()
    const results = page.getByRole("list", { name: "Connection test results" })
    await expect(results).toContainText("Token accepted")
    await expect(results).toContainText("The MCP server answered the handshake")

    // Once the dialog is gone the plaintext is not in the page, the list, or web storage.
    const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))
    expect(stored).not.toContain(token)
    const row = page.getByRole("list", { name: "API tokens" }).getByRole("listitem").filter({ hasText: name })
    await expect(row).toBeVisible()
    expect(await row.innerText()).not.toContain(token)

    await row.getByRole("button", { name: `Revoke ${name}` }).click()
    await page.getByRole("button", { name: "Revoke token" }).click()
    await expect(row).toBeHidden()
    expect(await authed()).toBe(false)
    await bearer.dispose()
    await api.dispose()
  })

  test("the connect guide shows this server's URLs and the right client snippets", async ({ page }) => {
    await page.goto("/settings?tab=api")
    await hydrated(page)
    await expect(page.getByText(`${LIVE.a}/mcp`, { exact: true }).first()).toBeVisible()
    await page.getByRole("tab", { name: "Cursor" }).click()
    await expect(page.getByLabel("Cursor snippet", { exact: true })).toContainText(`${LIVE.a}/mcp`)
    await page.getByRole("tab", { name: "REST (curl)" }).click()
    await expect(page.getByLabel("REST (curl) snippet", { exact: true })).toContainText("/api/v1")
  })

  test("appearance preferences apply immediately and survive a reload", async ({ page }) => {
    await page.goto("/settings?tab=appearance")
    await hydrated(page)
    const html = page.locator("html")
    const choose = (group: string, option: string) => page.getByRole("radiogroup", { name: group }).getByText(option, { exact: true }).click()
    await choose("Density", "Compact")
    await choose("Motion", "Reduce")
    await expect(html).toHaveAttribute("data-density", "compact")
    await expect(html).toHaveAttribute("data-motion", "reduce")
    await page.reload()
    await hydrated(page)
    await expect(html).toHaveAttribute("data-density", "compact")
    await expect(html).toHaveAttribute("data-motion", "reduce")
    await choose("Density", "Comfortable")
    await choose("Motion", "System")
    await expect(html).toHaveAttribute("data-density", "comfortable")
  })
})
