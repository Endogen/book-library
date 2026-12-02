import { describe, expect, it } from "vitest"
import { WIDGET_TYPES } from "@/lib/api/schemas/analytics"
import { collides } from "./grid-layout"
import { GALLERY, TEMPLATES, templateById, widgetsFromTemplate } from "./gallery"

describe("GALLERY", () => {
  it("offers every widget type once", () => {
    expect(GALLERY.map((g) => g.type).sort()).toEqual([...WIDGET_TYPES].sort())
  })
  it("gives chart types a query and static types none", () => {
    for (const g of GALLERY) {
      const isStatic = g.type === "text" || g.type === "insight"
      expect(Boolean(g.spec.query)).toBe(!isStatic)
    }
  })
})

describe("templates", () => {
  it("lays every template out without overlaps and with unique ids", () => {
    for (const t of TEMPLATES) {
      const ws = widgetsFromTemplate(t)
      expect(ws).toHaveLength(t.specs.length)
      expect(new Set(ws.map((w) => w.id)).size).toBe(ws.length)
      const items = ws.map((w) => ({ id: w.id, ...w.layout }))
      for (const a of items) for (const b of items) expect(collides(a, b)).toBe(false)
    }
  })
  it("starts KPI tiles in one row", () => {
    const ws = widgetsFromTemplate(templateById("reading"))
    expect(ws.filter((w) => w.type === "kpi").map((w) => w.layout.y)).toEqual([0, 0, 0, 0])
  })
  it("falls back to blank", () => {
    expect(templateById("nope").id).toBe("blank")
  })
})
