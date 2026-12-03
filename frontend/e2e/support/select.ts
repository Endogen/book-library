import type { Locator, Page } from "@playwright/test"
import { expect } from "./test"

/** The open themed listbox (one at a time: a Select is modal while open). */
export const listbox = (page: Page) => page.getByRole("listbox")

/** Opens a Select from its trigger (found by role "combobox" + accessible name) and waits for its list. */
export async function openSelect(page: Page, trigger: Locator) {
  await trigger.scrollIntoViewIfNeeded()
  await trigger.click()
  await expect(listbox(page)).toBeVisible()
  // Let the zoom/fade-in finish so boxes are measured at rest, not mid-scale. Only the open one: the list picked from a moment ago may still be fading out.
  await page.locator("[data-slot=select-content][data-open]").evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)))
  return listbox(page)
}

/** Picks an option by its text, like `selectOption` did on a native select, and waits for the list to go away. */
export async function pickOption(page: Page, trigger: Locator, option: string | RegExp) {
  const list = await openSelect(page, trigger)
  await list.getByRole("option", { name: option, exact: typeof option === "string" }).click()
  await expect(list).toBeHidden()
}
