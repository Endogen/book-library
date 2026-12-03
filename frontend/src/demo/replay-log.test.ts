import { beforeEach, describe, expect, it } from "vitest"
import { createReplayLog, isWrite } from "./replay-log"

const login = { method: "POST", pathname: "/book-library/api/v1/auth/login", search: "", body: { password: "demo" } }

describe("createReplayLog", () => {
  beforeEach(() => sessionStorage.clear())

  it("keeps the calls in order, across instances (a navigation creates a new one)", () => {
    createReplayLog(sessionStorage).record(login)
    createReplayLog(sessionStorage).record({ method: "PATCH", pathname: "/book-library/api/v1/books/b01", search: "", body: { title: "Dune II" } })
    expect(createReplayLog(sessionStorage).calls().map((c) => c.method)).toEqual(["POST", "PATCH"])
  })

  it("forgets everything on clear", () => {
    const log = createReplayLog(sessionStorage)
    log.record(login)
    log.clear()
    expect(log.calls()).toEqual([])
  })

  it("starts empty when storage holds something else, and survives storage that refuses writes", () => {
    sessionStorage.setItem("codex.demo.calls", "not json")
    expect(createReplayLog(sessionStorage).calls()).toEqual([])
    const full = createReplayLog({ getItem: () => null, setItem: () => { throw new Error("quota") }, removeItem: () => { throw new Error("blocked") } })
    expect(() => full.record(login)).not.toThrow()
    expect(() => full.clear()).not.toThrow()
  })
})

describe("isWrite", () => {
  it("treats everything but reads as a change", () => {
    expect(["GET", "get", "HEAD"].some(isWrite)).toBe(false)
    expect(["POST", "PUT", "PATCH", "DELETE"].every(isWrite)).toBe(true)
  })
})
