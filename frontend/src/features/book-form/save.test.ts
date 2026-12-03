import { afterEach, describe, expect, it, vi } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../fixtures/books"
import { installFetchMock } from "@/test/fetch-mock"
import { testQueryClient } from "@/test/render"
import { NO_COVER, remoteCover } from "./cover"
import { EMPTY_VALUES } from "./model"
import { createBookFromForm } from "./save"

const values = { ...EMPTY_VALUES, title: "  Dune  " }
const created = toApiBook(FIXTURE_BOOKS[0])

describe("createBookFromForm", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("sends the provider the data came from as metadata_source", async () => {
    const mock = installFetchMock().on("POST", "/api/v1/books", { status: 201, json: created })
    await createBookFromForm(testQueryClient(), values, NO_COVER, [], { metadataSource: "openlibrary" })
    expect(mock.callsTo("POST", "/api/v1/books")[0].body).toMatchObject({ title: "Dune", metadata_source: "openlibrary" })
  })

  it("leaves metadata_source out when the book was typed by hand", async () => {
    const mock = installFetchMock().on("POST", "/api/v1/books", { status: 201, json: created })
    await createBookFromForm(testQueryClient(), values, NO_COVER, [], { metadataSource: null })
    expect(mock.callsTo("POST", "/api/v1/books")[0].body).not.toHaveProperty("metadata_source")
  })

  it("passes metadata_source with the extras of a remote-cover import, and names the provider", async () => {
    const mock = installFetchMock().on("POST", "/api/v1/lookup/candidate/import", { status: 201, json: created })
    await createBookFromForm(testQueryClient(), values, remoteCover("https://example.test/c.jpg"), [], { metadataSource: "googlebooks" })
    expect(mock.callsTo("POST", "/api/v1/lookup/candidate/import")[0].body).toMatchObject({
      candidate: { title: "Dune", provider: "googlebooks", cover_url: "https://example.test/c.jpg" },
      extra: { metadata_source: "googlebooks" },
    })
  })
})
