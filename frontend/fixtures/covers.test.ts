import { describe, expect, it } from "vitest"
import { coverSvg, TEXT_WIDTH } from "./covers"

/** The (font size, characters) of every title line in a cover. */
function lines(svg: string) {
  return [...svg.matchAll(/<text x="200" y="[\d.]+" text-anchor="middle" font-family="Georgia[^"]*" font-size="(\d+)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({ size: Number(m[1]), chars: m[2].length }))
}

describe("coverSvg", () => {
  it.each(["The Almanac and the Quiet Year", "Dune", "Gödel, Escher, Bach: An Eternal Golden Braid", "Extraordinarily Uncharacteristically"])("keeps every line of %j inside the frame", (title) => {
    for (const { size, chars } of lines(coverSvg(title, "Katja Petrov", "#35374f"))) expect(size * 0.56 * chars).toBeLessThanOrEqual(TEXT_WIDTH + 1)
  })
})
