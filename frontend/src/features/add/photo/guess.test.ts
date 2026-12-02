import { describe, expect, it } from "vitest"
import { cleanLines, guessCover, looksLikeName, togglePart, type OcrLine } from "./guess"

const line = (text: string, height: number, top: number, confidence = 90): OcrLine => ({ text, height, top, confidence })

describe("looksLikeName", () => {
  it.each(["Susanna Clarke", "MARLEN HAUSHOFER", "Ursula K. Le Guin", "Ludwig van Beethoven", "J. R. R. Tolkien", "Jean-Paul Sartre"])("accepts %s", (name) => {
    expect(looksLikeName(name)).toBe(true)
  })
  it.each(["Piranesi", "the left hand of darkness", "Catch 22", "A Novel Of Mystery And Wonder In Rooms", "2020"])("rejects %s", (text) => {
    expect(looksLikeName(text)).toBe(false)
  })
})

describe("cleanLines", () => {
  it("drops garbage, low confidence and sorts into reading order", () => {
    const lines = cleanLines([line("PIRANESI", 80, 300), line("|_ ~~ ;;", 20, 10), line("x", 20, 20), line("blurry words", 20, 30, 12), line("  Susanna   Clarke ", 30, 700)])
    expect(lines.map((l) => l.text)).toEqual(["PIRANESI", "Susanna Clarke"])
    expect(lines.map((l) => l.id)).toEqual([0, 1])
  })
})

describe("guessCover", () => {
  it("picks the biggest type as title and the name as author", () => {
    const g = guessCover([line("PIRANESI", 90, 250), line("Susanna Clarke", 32, 700), line("A NOVEL", 18, 100)])
    expect(g).toMatchObject({ title: "PIRANESI", author: "Susanna Clarke" })
  })

  it("joins a multi-line title of similar type size", () => {
    const g = guessCover([line("URSULA K. LE GUIN", 30, 80), line("THE LEFT HAND", 70, 300), line("OF DARKNESS", 68, 390), line("A NOVEL", 20, 600)])
    expect(g.title).toBe("THE LEFT HAND OF DARKNESS")
    expect(g.author).toBe("URSULA K. LE GUIN")
    expect(g.titleIds).toHaveLength(2)
  })

  it("understands a by-line and strips the prefix", () => {
    const g = guessCover([line("The Remains of the Day", 60, 200), line("by Kazuo Ishiguro", 28, 640)])
    expect(g).toMatchObject({ title: "The Remains of the Day", author: "Kazuo Ishiguro" })
  })

  it("handles a German cover", () => {
    const g = guessCover([line("Marlen Haushofer", 34, 90), line("Die Wand", 100, 300), line("Roman", 22, 520)])
    expect(g).toMatchObject({ title: "Die Wand", author: "Marlen Haushofer" })
  })

  it("lets a huge author name yield the title to a clear second line", () => {
    const g = guessCover([line("STEPHEN KING", 100, 60), line("The Shining", 70, 400), line("#1 NEW YORK TIMES BESTSELLER", 20, 20)])
    expect(g).toMatchObject({ title: "The Shining", author: "STEPHEN KING" })
  })

  it("ignores praise and taglines", () => {
    const g = guessCover([line("“Utterly gripping, a masterpiece of suspense”", 24, 40), line("Gone Girl", 90, 300), line("Gillian Flynn", 40, 650), line("Winner of the Booker Prize", 20, 760)])
    expect(g).toMatchObject({ title: "Gone Girl", author: "Gillian Flynn" })
  })

  it("keeps a lone line as the title", () => {
    expect(guessCover([line("Dune", 90, 300)])).toMatchObject({ title: "Dune", author: "" })
  })

  it("returns nothing for an unreadable picture", () => {
    expect(guessCover([line("...", 20, 10), line("1 2 3", 20, 40, 10)])).toMatchObject({ title: "", author: "", titleIds: [], authorId: null })
    expect(guessCover([])).toMatchObject({ title: "", author: "" })
  })
})

describe("togglePart", () => {
  it("fills an empty field, appends and removes", () => {
    expect(togglePart("", "THE LEFT HAND")).toBe("THE LEFT HAND")
    expect(togglePart("THE LEFT HAND", "OF DARKNESS")).toBe("THE LEFT HAND OF DARKNESS")
    expect(togglePart("THE LEFT HAND OF DARKNESS", "OF DARKNESS")).toBe("THE LEFT HAND")
    expect(togglePart("Piranesi", "piranesi")).toBe("")
  })
})
