import { z } from "zod"

/**
 * A structural summary of a zod schema, used to compare a hand-kept schema with the one generated from the
 * backend's OpenAPI (`../generated/zod.gen.ts`). It looks at what drifts when a backend model changes (the key
 * set, nullability, optionality, enum values, the kind of value) and ignores what the app deliberately adds
 * (defaults, transforms, refinements, `looseObject`).
 */
export type Optionality = "required" | "default" | "optional"

export interface Shape {
  /** `object | array | record | enum | string | number | boolean | decimal | union | lazy | unknown | other` */
  kind: string
  nullable: boolean
  optionality: Optionality
  keys?: Record<string, Shape>
  item?: Shape
  values?: string[]
}

type Def = { type: string } & Record<string, unknown>
const defOf = (schema: z.core.$ZodType): Def => schema._zod.def as Def
const childOf = (def: Def, key: string): z.core.$ZodType => def[key] as z.core.$ZodType

const WRAPPERS = new Set(["readonly", "catch", "nonoptional", "success"])
const SCALARS = new Set(["string", "number", "boolean", "bigint", "date"])

/** Pydantic's Decimal: a number or a numeric string on the wire, a number in the app. */
function isDecimalUnion(def: Def): boolean {
  const kinds = (def.options as z.core.$ZodType[]).map((o) => (defOf(o).type === "pipe" ? defOf(childOf(defOf(o), "in")).type : defOf(o).type)).sort()
  return kinds.length === 2 && kinds[0] === "number" && kinds[1] === "string"
}

function enumValues(def: Def): string[] {
  if (def.type === "literal") return (def.values as unknown[]).map(String).sort()
  return Object.values(def.entries as Record<string, unknown>).map(String).sort()
}

type Leaf = Pick<Shape, "kind" | "values" | "keys" | "item">

const shapeEntries = (def: Def) => Object.entries(def.shape as Record<string, z.core.$ZodType>).map(([k, v]) => [k, describe(v)] as const)
const enumLeaf = (def: Def): Leaf => ({ kind: "enum", values: enumValues(def) })
const unknownLeaf = (): Leaf => ({ kind: "unknown" })

const LEAVES: Record<string, (def: Def) => Leaf> = {
  object: (def) => ({ kind: "object", keys: Object.fromEntries(shapeEntries(def)) }),
  array: (def) => ({ kind: "array", item: describe(childOf(def, "element")) }),
  record: (def) => ({ kind: "record", item: describe(childOf(def, "valueType")) }),
  union: (def) => ({ kind: isDecimalUnion(def) ? "decimal" : "union" }),
  lazy: () => ({ kind: "lazy" }),
  enum: enumLeaf,
  literal: enumLeaf,
  unknown: unknownLeaf,
  any: unknownLeaf,
}

function leaf(def: Def): Leaf {
  return LEAVES[def.type]?.(def) ?? { kind: SCALARS.has(def.type) ? def.type : "other" }
}

/** `a.transform(f).pipe(b)` is described by `b`; `decimal.pipe(number)` stays a decimal; a bare transform by its input. */
function pipeTarget(def: Def): z.core.$ZodType {
  const input = childOf(def, "in")
  const output = childOf(def, "out")
  if (defOf(output).type === "transform") return input
  const inDef = defOf(input)
  return inDef.type === "union" && isDecimalUnion(inDef) ? input : output
}

export function describe(schema: z.core.$ZodType): Shape {
  let current = schema
  let nullable = false
  let optionality: Optionality = "required"
  for (;;) {
    const def = defOf(current)
    if (def.type === "nullable") nullable = true
    else if (def.type === "optional") optionality = optionality === "default" ? "default" : "optional"
    else if (def.type === "default" || def.type === "prefault") optionality = "default"
    else if (def.type === "pipe") {
      current = pipeTarget(def)
      continue
    } else if (!WRAPPERS.has(def.type)) return { ...leaf(def), nullable, optionality }
    current = childOf(def, "innerType")
  }
}

/** Kinds that carry no comparable structure on at least one side (recursive or free-form values). */
const OPAQUE = new Set(["union", "lazy", "unknown", "other"])
const DECIMAL_LIKE = new Set(["decimal", "number", "string"])

function kindsAgree(hand: string, generated: string): boolean {
  if (OPAQUE.has(hand) || OPAQUE.has(generated) || hand === generated) return true
  return (hand === "decimal" && DECIMAL_LIKE.has(generated)) || (generated === "decimal" && DECIMAL_LIKE.has(hand))
}

const same = (a: string[] = [], b: string[] = []) => a.join("|") === b.join("|")

function keyIssues(hand: Record<string, Shape>, generated: Record<string, Shape>, path: string): string[] {
  const issues = Object.keys(generated)
    .filter((k) => !(k in hand))
    .map((k) => `${path}${k}: missing-in-hand-kept`)
  issues.push(...Object.keys(hand).filter((k) => !(k in generated)).map((k) => `${path}${k}: not-in-backend`))
  for (const k of Object.keys(generated)) if (k in hand) issues.push(...compareShapes(hand[k], generated[k], `${path}${k}`))
  return issues
}

function leafIssues(hand: Shape, generated: Shape, path: string): string[] {
  if (generated.keys && hand.keys) return keyIssues(hand.keys, generated.keys, `${path}.`)
  if (generated.item && hand.item) return compareShapes(hand.item, generated.item, `${path}[]`)
  if (generated.kind === "enum" && !same(hand.values, generated.values)) return [`${path}: enum-values (hand ${hand.values?.join(",")} / backend ${generated.values?.join(",")})`]
  return []
}

/**
 * What must hold for the hand-kept schema to parse every response the backend can send, and to type it truthfully:
 * the same keys, the same enum values, a compatible kind, `null` accepted where the backend may send it, and a
 * default or optional wherever the backend may omit the key. The hand-kept side may be MORE tolerant than the
 * backend (defaults for keys the server always sends, nullable where the server never sends null): that is the
 * point of validating at the edge, so it is not reported.
 */
export function compareShapes(hand: Shape, generated: Shape, path = ""): string[] {
  const issues: string[] = []
  if (!kindsAgree(hand.kind, generated.kind)) return [`${path}: kind (hand ${hand.kind} / backend ${generated.kind})`]
  if (generated.nullable && !hand.nullable) issues.push(`${path}: not-nullable-in-hand-kept`)
  if (generated.optionality === "optional" && hand.optionality === "required") issues.push(`${path}: required-in-hand-kept`)
  return [...issues, ...leafIssues(hand, generated, path)]
}

/**
 * Request models (the body the app sends): the backend rejects unknown keys and demands its required ones, so the
 * key sets, enum values and kinds must agree and every backend-required key must be required in the hand-kept
 * schema. The app is free to send less (omit a nullable key, never send `null`).
 */
export function compareRequestShapes(hand: Shape, generated: Shape, path = ""): string[] {
  if (!kindsAgree(hand.kind, generated.kind)) return [`${path}: kind (hand ${hand.kind} / backend ${generated.kind})`]
  const handKeys = hand.keys ?? {}
  const issues = Object.entries(generated.keys ?? {}).flatMap(([k, v]) => {
    if (!(k in handKeys)) return [`${path}.${k}: missing-in-hand-kept`]
    const own = v.optionality === "required" && handKeys[k].optionality !== "required" ? [`${path}.${k}: backend-requires-it`] : []
    return [...own, ...compareRequestShapes(handKeys[k], v, `${path}.${k}`)]
  })
  issues.push(...Object.keys(handKeys).filter((k) => !(k in (generated.keys ?? {}))).map((k) => `${path}.${k}: not-in-backend`))
  if (generated.kind === "enum" && !same(hand.values, generated.values)) issues.push(`${path}: enum-values`)
  return issues
}
