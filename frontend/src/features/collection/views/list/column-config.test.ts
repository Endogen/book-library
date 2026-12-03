import { describe, expect, it } from "vitest"
import { DEFAULT_COLUMNS } from "@/lib/book-columns"
import { specFor } from "./columns"
import {
  DEFAULT_CONFIG,
  MAX_WIDTH,
  columnWidth,
  parseStored,
  reduceConfig,
  resolveColumns,
  serialise,
  totalWidth,
  type ColumnConfig,
} from "./column-config"

const base: ColumnConfig = { columns: ["cover", "title", "authors", "rating"], widths: {}, density: "comfortable" }

describe("reduceConfig", () => {
  it("shows a hidden column at the end and hides a visible one", () => {
    expect(reduceConfig(base, { type: "toggle", key: "publisher" }).columns).toEqual(["cover", "title", "authors", "rating", "publisher"])
    expect(reduceConfig(base, { type: "toggle", key: "authors" }).columns).toEqual(["cover", "title", "rating"])
  })

  it("never hides the last column", () => {
    const one = { ...base, columns: ["title"] }
    expect(reduceConfig(one, { type: "toggle", key: "title" })).toBe(one)
  })

  it("ignores unknown column keys", () => {
    expect(reduceConfig(base, { type: "toggle", key: "nope" })).toBe(base)
  })

  it("moves a column to an index, clamped", () => {
    expect(reduceConfig(base, { type: "move", key: "rating", to: 1 }).columns).toEqual(["cover", "rating", "title", "authors"])
    expect(reduceConfig(base, { type: "move", key: "cover", to: 99 }).columns).toEqual(["title", "authors", "rating", "cover"])
    expect(reduceConfig(base, { type: "move", key: "cover", to: -5 })).toBe(base)
  })

  it("nudges a column one place and stops at the ends", () => {
    expect(reduceConfig(base, { type: "nudge", key: "title", dir: 1 }).columns).toEqual(["cover", "authors", "title", "rating"])
    expect(reduceConfig(base, { type: "nudge", key: "cover", dir: -1 })).toBe(base)
    expect(reduceConfig(base, { type: "nudge", key: "rating", dir: 1 })).toBe(base)
  })

  it("resizes within the column's limits", () => {
    expect(reduceConfig(base, { type: "resize", key: "title", width: 400 }).widths.title).toBe(400)
    expect(reduceConfig(base, { type: "resize", key: "title", width: 10 }).widths.title).toBe(140)
    expect(reduceConfig(base, { type: "resize", key: "title", width: 99999 }).widths.title).toBe(MAX_WIDTH)
  })

  it("does not resize the fixed cover column", () => {
    expect(reduceConfig(base, { type: "resize", key: "cover", width: 300 })).toBe(base)
  })

  it("changes density and resets everything", () => {
    const dense = reduceConfig(base, { type: "density", density: "compact" })
    expect(dense.density).toBe("compact")
    const custom = reduceConfig(dense, { type: "resize", key: "title", width: 500 })
    expect(reduceConfig(custom, { type: "reset" })).toEqual(DEFAULT_CONFIG)
  })

  it("replaces the column list wholesale, normalised", () => {
    expect(reduceConfig(base, { type: "set", keys: ["title", "title", "bogus", "tags"] }).columns).toEqual(["title", "tags"])
    expect(reduceConfig(base, { type: "set", keys: [] }).columns).toEqual([...DEFAULT_COLUMNS])
  })
})

describe("columnWidth and totalWidth", () => {
  it("falls back to the catalogue width", () => {
    expect(columnWidth(base, "title")).toBe(280)
    expect(columnWidth({ ...base, widths: { title: 333 } }, "title")).toBe(333)
  })

  it("adds the visible columns", () => {
    expect(totalWidth({ ...base, columns: ["cover", "title"] })).toBe(72 + 280)
  })
})

describe("persistence", () => {
  it("round-trips through JSON", () => {
    const config: ColumnConfig = { columns: ["title", "tags"], widths: { title: 300 }, density: "compact" }
    expect(parseStored(serialise(config))).toEqual(config)
  })

  it("survives garbage and drops bad parts", () => {
    expect(parseStored(null)).toBeNull()
    expect(parseStored("not json")).toBeNull()
    expect(parseStored('{"columns": 3}')).toBeNull()
    const partial = parseStored('{"columns":["title","zzz"],"widths":{"title":"wide","tags":210,"zzz":9},"density":"huge"}')
    expect(partial).toEqual({ columns: ["title"], widths: { tags: 210 }, density: "comfortable" })
  })
})

describe("resolveColumns", () => {
  const local = ["title", "tags"]
  const server = ["title", "authors", "rating"]

  it("prefers the server list when signed in", () => {
    expect(resolveColumns({ authenticated: true, local, server })).toEqual(server)
    expect(resolveColumns({ authenticated: true, local, server: [] })).toEqual(local)
  })

  it("prefers this device's list when anonymous", () => {
    expect(resolveColumns({ authenticated: false, local, server })).toEqual(local)
    expect(resolveColumns({ authenticated: false, local: null, server })).toEqual(server)
  })

  it("falls back to the defaults", () => {
    expect(resolveColumns({ authenticated: false, local: null, server: undefined })).toEqual([...DEFAULT_COLUMNS])
    expect(resolveColumns({ authenticated: true, local: null, server: ["bogus"] })).toEqual([...DEFAULT_COLUMNS])
  })
})

describe("resizing back to the default width", () => {
  it("forgets the stored width so the column is free to give way again", () => {
    const sized = reduceConfig(DEFAULT_CONFIG, { type: "resize", key: "title", width: 400 })
    expect(sized.widths.title).toBe(400)
    const reset = reduceConfig(sized, { type: "resize", key: "title", width: specFor("title").width })
    expect(reset.widths).toEqual({})
  })
})
