import { describe, expect, it } from "vitest"
import { z } from "zod"
import { installFetchMock } from "@/test/fetch-mock"
import { api, buildQuery } from "./client"
import { ApiError } from "./errors"

describe("buildQuery", () => {
  it("skips empty values and repeats array params", () => {
    const qs = buildQuery({ q: "dune", tag: ["a", "b"], limit: 20, empty: "", nothing: undefined, no: null, yes: true, off: false })
    expect(qs).toBe("q=dune&tag=a&tag=b&limit=20&yes=true&off=false")
  })
  it("returns an empty string when there is nothing to send", () => {
    expect(buildQuery({})).toBe("")
  })
})

describe("api client", () => {
  it("GETs same-origin with credentials and validates the body with zod", async () => {
    const mock = installFetchMock().on("GET", "/api/v1/ping", { json: { ok: true } })
    const out = await api.get("/ping", { schema: z.object({ ok: z.boolean() }) })
    expect(out).toEqual({ ok: true })
    const [req] = mock.calls()
    expect(req.init.credentials).toBe("include")
    expect(req.headers.get("accept")).toBe("application/json")
  })

  it("serialises the query string", async () => {
    const mock = installFetchMock().on("GET", "/api/v1/books", { json: {} })
    await api.get("/books", { query: { q: "x", tag: ["a", "b"] } })
    expect(mock.calls()[0].url.search).toBe("?q=x&tag=a&tag=b")
  })

  it("sends JSON bodies with a content-type", async () => {
    const mock = installFetchMock().on("POST", "/api/v1/auth/login", { json: { authenticated: true } })
    await api.post("/auth/login", { password: "pw" })
    const [req] = mock.calls()
    expect(req.headers.get("content-type")).toBe("application/json")
    expect(req.body).toEqual({ password: "pw" })
  })

  it("lets the browser set the multipart boundary for FormData", async () => {
    const mock = installFetchMock().on("POST", "/api/v1/images", { json: { id: "i" } })
    const form = new FormData()
    form.set("file", new Blob(["x"]), "a.png")
    await api.post("/images", form)
    expect(mock.calls()[0].headers.get("content-type")).toBeNull()
  })

  it("parses the contract error model into a typed ApiError", async () => {
    installFetchMock().on("GET", "/api/v1/books/x", {
      status: 404,
      json: { error: { code: "book_not_found", message: "No such book", details: { id: "x" } } },
    })
    const err = await api.get("/books/x").catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 404, code: "book_not_found", message: "No such book", details: { id: "x" } })
  })

  it("falls back to a generic code for non-contract error bodies", async () => {
    installFetchMock().on("GET", "/api/v1/boom", { status: 502, body: "Bad gateway" })
    const err = await api.get("/boom").catch((e: unknown) => e)
    expect(err).toMatchObject({ status: 502, code: "http_502" })
  })

  it("maps FastAPI 422 detail arrays to a validation error", async () => {
    installFetchMock().on("POST", "/api/v1/books", { status: 422, json: { detail: [{ loc: ["body", "title"], msg: "Field required" }] } })
    const err = await api.post("/books", {}).catch((e: unknown) => e)
    expect(err).toMatchObject({ status: 422, code: "validation_error" })
    expect((err as ApiError).message).toContain("Field required")
  })

  it("rejects responses that violate the schema", async () => {
    installFetchMock().on("GET", "/api/v1/ping", { json: { ok: "yes" } })
    const err = await api.get("/ping", { schema: z.object({ ok: z.boolean() }) }).catch((e: unknown) => e)
    expect(err).toMatchObject({ code: "invalid_response", status: 200 })
  })

  it("returns undefined for 204", async () => {
    installFetchMock().on("DELETE", "/api/v1/books/1", { status: 204 })
    await expect(api.delete("/books/1")).resolves.toBeUndefined()
  })

  it("wraps network failures", async () => {
    installFetchMock() // no route -> fetch rejects
    const err = await api.get("/anything").catch((e: unknown) => e)
    expect(err).toMatchObject({ status: 0, code: "network_error" })
  })
})
