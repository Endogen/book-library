import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { renderCell, type CellEnv } from "./cells"
import type { ListRow } from "./columns"

const TAGS = ["classic", "sci-fi", "favourite", "signed", "gift", "to-reread"]
const row = { id: "b1", title: "Dune", tags: TAGS, categories: [] } as unknown as ListRow
const env = (width?: number): CellEnv => ({ locale: "en", density: "comfortable", loading: false, activate: () => {}, width })

function tagsAt(width?: number) {
  const { unmount } = render(<>{renderCell("tags", row, env(width))}</>)
  const shown = TAGS.filter((tag) => screen.queryByText(tag))
  const more = screen.queryByText(/^\+\d+$/)?.textContent ?? null
  unmount()
  return { shown, more }
}

describe("the tags cell", () => {
  it("shows as many tags as the column holds and counts the rest", () => {
    const narrow = tagsAt(120)
    const wide = tagsAt(320)
    expect(narrow.shown.length).toBeLessThan(wide.shown.length)
    for (const { shown, more } of [narrow, wide]) expect(more).toBe(`+${TAGS.length - shown.length}`)
  })

  it("shows every tag and no count when the column is wide enough", () => {
    expect(tagsAt(1000)).toEqual({ shown: TAGS, more: null })
  })

  it("keeps the first tag and the count in a column too narrow for even one chip", () => {
    expect(tagsAt(30)).toEqual({ shown: ["classic"], more: "+5" })
  })

  it("lists every tag on the phone cards, which have no column width", () => {
    expect(tagsAt(undefined)).toEqual({ shown: TAGS, more: null })
  })

  it("keeps the whole list in the tooltip", () => {
    render(<>{renderCell("tags", row, env(120))}</>)
    expect(screen.getByTitle(TAGS.join(", "))).toBeTruthy()
  })
})
