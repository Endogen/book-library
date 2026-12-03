import { describe, expect, it } from "vitest"
import { z } from "zod"
import { decimal, nullableString } from "./common"
import { compareRequestShapes, compareShapes, describe as shapeOf } from "./schema-shape"

const diff = (hand: z.core.$ZodType, generated: z.core.$ZodType) => compareShapes(shapeOf(hand), shapeOf(generated))

/** What the generator emits for a backend model, and what a hand-kept twin looks like. */
const generated = z.object({ id: z.uuid(), title: z.string(), note: z.string().nullable(), state: z.enum(["a", "b"]), price: z.number().nullable(), tags: z.array(z.string()), flag: z.boolean().optional().default(false) })
const handKept = z.object({ id: z.string(), title: z.string(), note: nullableString, state: z.enum(["b", "a"]), price: decimal.nullable().default(null), tags: z.array(z.string()).default([]), flag: z.boolean().default(false) })

describe("compareShapes", () => {
  it("accepts a hand-kept twin that only adds tolerance (defaults, Decimal coercion, key order)", () => {
    expect(diff(handKept, generated)).toEqual([])
  })

  it("reports a field the backend gained", () => {
    expect(diff(handKept, generated.extend({ isbn: z.string() }))).toEqual([".isbn: missing-in-hand-kept"])
  })

  it("reports a field the backend dropped", () => {
    expect(diff(handKept.extend({ legacy: z.string() }), generated)).toEqual([".legacy: not-in-backend"])
  })

  it("reports a field that became nullable on the backend", () => {
    expect(diff(handKept, generated.extend({ title: z.string().nullable() }))).toEqual([".title: not-nullable-in-hand-kept"])
  })

  it("reports a key the backend may now omit that the hand-kept schema requires", () => {
    expect(diff(handKept, generated.extend({ title: z.string().optional() }))).toEqual([".title: required-in-hand-kept"])
  })

  it("reports a changed enum, kind or nested model, with the path", () => {
    expect(diff(handKept, generated.extend({ state: z.enum(["a", "b", "c"]) }))).toEqual([expect.stringContaining(".state: enum-values")])
    expect(diff(handKept, generated.extend({ title: z.number() }))).toEqual([".title: kind (hand string / backend number)"])
    const nested = (extra: z.ZodRawShape) => z.object({ items: z.array(z.object({ id: z.string(), ...extra })) })
    expect(diff(nested({}), nested({ added: z.int() }))).toEqual([".items[].added: missing-in-hand-kept"])
  })
})

describe("compareRequestShapes", () => {
  const request = z.object({ title: z.string(), note: z.string().nullish() })
  const check = (hand: z.core.$ZodType) => compareRequestShapes(shapeOf(hand), shapeOf(request))

  it("lets the app send less than the backend accepts", () => {
    expect(check(z.object({ title: z.string(), note: z.string().optional() }))).toEqual([])
  })

  it("rejects a key the backend would refuse and a required key the app may omit", () => {
    expect(check(z.object({ title: z.string(), note: z.string().optional(), live_price: z.number() }))).toEqual([".live_price: not-in-backend"])
    expect(check(z.object({ title: z.string().optional(), note: z.string().optional() }))).toEqual([".title: backend-requires-it"])
  })
})
