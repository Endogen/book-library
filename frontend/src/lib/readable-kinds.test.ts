import { describe, expect, it } from "vitest"
import { isReadableKind } from "./readable-kinds"

describe("isReadableKind", () => {
  it.each(["epub", "pdf", "txt", "md"])("accepts %s", (kind) => expect(isReadableKind(kind)).toBe(true))
  it.each(["mobi", "docx", "", "EPUB"])("rejects %j", (kind) => expect(isReadableKind(kind)).toBe(false))
})
