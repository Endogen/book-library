import { screen, within } from "@testing-library/react"
import type { UserEvent } from "@testing-library/user-event"

/** Opens a themed Select by its accessible name and picks the option with the given text. */
export async function chooseOption(user: UserEvent, name: string | RegExp, option: string | RegExp) {
  await user.click(screen.getByRole("combobox", { name }))
  await user.click(within(await screen.findByRole("listbox")).getByRole("option", { name: option }))
}
