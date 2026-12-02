/** Columns already shown by every card (or with nothing to show). */
const CARD_HEAD = new Set(["cover", "title", "subtitle", "authors", "spine_color"])

export const CARD_FIELD_LIMIT = 3

/** The fields a phone card shows below title and author: the first few of the owner's columns, in their order. */
export function cardFields(columns: readonly string[], limit = CARD_FIELD_LIMIT): string[] {
  return columns.filter((key) => !CARD_HEAD.has(key)).slice(0, limit)
}
