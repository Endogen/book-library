import { afterEach, describe, expect, it, vi } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../fixtures/books"
import { installFetchMock } from "@/test/fetch-mock"
import { testQueryClient } from "@/test/render"
import { NO_COVER, remoteCover } from "./cover"
import { EMPTY_VALUES, toPayload } from "./model"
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

  // Pins the whole request, so the typing of the candidate can never change what is sent (nothing but these four candidate
  // fields; the backend fills the rest of its BookCandidate with defaults).
  it("imports a remote cover with exactly this body for a typical candidate: four candidate fields, the form's payload as extra", async () => {
    const mock = installFetchMock().on("POST", "/api/v1/lookup/candidate/import", { status: 201, json: created })
    const typed = { ...EMPTY_VALUES, title: "  Dune  ", authors: ["Frank Herbert"], barcode: "9780441013593", publisher: "Ace" }
    await createBookFromForm(testQueryClient(), typed, remoteCover("https://example.test/c.jpg", "openlibrary"), [], { metadataSource: "googlebooks" })
    const { candidate, extra } = mock.callsTo("POST", "/api/v1/lookup/candidate/import")[0].body as { candidate: unknown; extra: unknown }
    expect(candidate).toEqual({ title: "Dune", provider: "openlibrary", cover_url: "https://example.test/c.jpg", barcode: "9780441013593" })
    expect(extra).toEqual({ ...toPayload(typed), metadata_source: "googlebooks" })
  })

  it("names the candidate's provider 'manual' when neither the cover nor the form knows one, and sends a null barcode", async () => {
    const mock = installFetchMock().on("POST", "/api/v1/lookup/candidate/import", { status: 201, json: created })
    await createBookFromForm(testQueryClient(), values, remoteCover("https://example.test/c.jpg"), [], {})
    expect(mock.callsTo("POST", "/api/v1/lookup/candidate/import")[0].body).toMatchObject({
      candidate: { title: "Dune", provider: "manual", cover_url: "https://example.test/c.jpg", barcode: null },
    })
    const body = mock.callsTo("POST", "/api/v1/lookup/candidate/import")[0].body as { candidate: Record<string, unknown> }
    expect(Object.keys(body.candidate).sort()).toEqual(["barcode", "cover_url", "provider", "title"])
  })
})
