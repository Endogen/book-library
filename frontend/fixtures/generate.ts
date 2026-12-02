/**
 * Deterministic generator for large fixture libraries (`MOCK_BOOKS=2000 npm run mock`).
 * Used to exercise virtualisation and the three collection views at scale; the first
 * twelve books of any generated library are the hand-written FIXTURE_BOOKS.
 */
import type { Book } from "../src/lib/api/schemas"
import { coverSvg, svgDataUrl } from "./covers.ts"
import { FIXTURE_BOOKS, type FixtureBook } from "./books.ts"

/** mulberry32: tiny seedable PRNG so every run produces the same shelves. */
function prng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ADJECTIVES = ["Silent", "Hollow", "Golden", "Last", "Forgotten", "Burning", "Winter", "Secret", "Iron", "Paper", "Salt", "Distant", "Crimson", "Quiet", "Broken", "Glass", "Northern", "Endless", "Pale", "Wandering"]
const NOUNS = ["Archive", "Cartographer", "Orchard", "Lighthouse", "Cathedral", "Compass", "Harvest", "Meridian", "Almanac", "Labyrinth", "Observatory", "Garden", "Empire", "Tide", "Mirror", "Atlas", "Chronicle", "Voyage", "Threshold", "Inheritance"]
const FORMS = ["The {a} {n}", "{n} of the {a} Sea", "A {a} {n}", "The {n}'s {a} Hours", "{a} {n}: A Novel", "On {a} {n}s", "The {n} and the {a} Year", "{n}"]
const FIRST = ["Anna", "Boris", "Clara", "Dmitri", "Elena", "Felix", "Greta", "Hugo", "Iris", "Jonas", "Katja", "Leo", "Mira", "Nils", "Olga", "Pavel", "Quinn", "Rosa", "Sven", "Tilda"]
const LAST = ["Aldric", "Brandt", "Castellane", "Dovrak", "Eriksen", "Fontaine", "Grayling", "Halloran", "Ivanova", "Jorgensen", "Kovac", "Lindqvist", "Marlowe", "Novak", "Okonkwo", "Petrov", "Quill", "Rasmussen", "Sorel", "Thorne"]
const CATEGORIES = ["Science fiction", "Fantasy", "Classics", "Mystery", "Historical fiction", "Literary fiction", "Science", "Philosophy", "Horror", "Biography", "Poetry", "Travel"]
const TAGS = ["classic", "debut", "award-winner", "reread", "gift", "translated", "short", "epic", "atmospheric", "slow-burn", "cosy", "dystopia"]
const COLORS = ["#6e1f2a", "#1f3a2e", "#1c2a44", "#4a2b3f", "#7a4a1d", "#2f3e46", "#3d2b1f", "#2d4a4a", "#5c2a1f", "#35374f", "#5b4b1a", "#27403a", "#52301b", "#3b2a4d"]
const STATUSES = ["unread", "unread", "read", "read", "read", "reading", "abandoned"] as const
const RARITIES = ["common", "common", "common", "common", "uncommon", "uncommon", "rare", "very_rare", "legendary"] as const
const BINDINGS = ["paperback", "paperback", "hardcover", "hardcover", "ebook"] as const
const CONDITIONS = ["mint", "near_mint", "very_good", "very_good", "good", "fair"] as const

export function generateBooks(count: number, seed = 7): FixtureBook[] {
  const rand = prng(seed)
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]
  const between = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))
  const base = FIXTURE_BOOKS[0]
  const out: FixtureBook[] = FIXTURE_BOOKS.slice(0, Math.min(count, FIXTURE_BOOKS.length)).map((b) => ({ ...b }))

  for (let i = out.length; i < count; i++) {
    const title = pick(FORMS).replace("{a}", pick(ADJECTIVES)).replace("{n}", pick(NOUNS))
    const author = `${pick(FIRST)} ${pick(LAST)}`
    const color = pick(COLORS)
    const pages = between(90, 900)
    const hasCover = rand() > 0.12
    const hasDims = rand() > 0.15
    const price = between(6, 60) + (rand() > 0.9 ? between(40, 400) : 0)
    const year = between(1950, 2024)
    const series = rand() > 0.82 ? `${pick(ADJECTIVES)} ${pick(NOUNS)} Cycle` : null
    const book: Book = {
      ...base,
      id: `g${String(i).padStart(5, "0")}`,
      title,
      authors: rand() > 0.9 ? [author, `${pick(FIRST)} ${pick(LAST)}`] : [author],
      subtitle: rand() > 0.85 ? "A collector's edition" : null,
      barcode: String(9780000000000 + i * 7),
      cover_image_id: hasCover ? `img-g${i}` : null,
      spine_color: rand() > 0.1 ? color : null,
      spine_image_id: null,
      dimensions: hasDims ? { height_mm: between(170, 262), width_mm: between(105, 170), thickness_mm: Math.max(8, Math.round(pages * 0.05 + between(-3, 6))) } : null,
      page_count: rand() > 0.05 ? pages : null,
      rating: rand() > 0.3 ? between(2, 10) / 2 : null,
      rarity: pick(RARITIES),
      tags: Array.from(new Set([pick(TAGS), pick(TAGS)])),
      categories: Array.from(new Set([pick(CATEGORIES), pick(CATEGORIES)])).slice(0, rand() > 0.7 ? 2 : 1),
      read_status: pick(STATUSES),
      has_file: false,
      published_date: `${year}`,
      binding: pick(BINDINGS),
      publisher: pick(["Ace", "Penguin", "Harvest", "Knopf", "Faber", "Suhrkamp", "Gallimard"]),
      language: rand() > 0.85 ? "de" : "en",
      series_name: series,
      series_index: series ? between(1, 5) : null,
      condition: pick(CONDITIONS),
      buy_price: price,
      buy_date: `${between(2015, 2024)}-0${between(1, 9)}-1${between(0, 9)}`,
      bought_at: pick(["Antiquariat Nord", "Amazon", "Flea market", "Gift", "Hugendubel"]),
      is_signed: rand() > 0.95,
      is_first_edition: rand() > 0.93,
      live_price: Math.round(price * (0.8 + rand() * 0.9) * 100) / 100,
      live_availability: pick(["in_stock", "out_of_stock", "used_only", "unknown"] as const),
      location: pick(["Study", "Hallway", "Bedroom", "Attic"]),
      created_at: new Date(Date.UTC(2020, 0, 1) + i * 86_400_000 * 0.9).toISOString(),
      updated_at: new Date(Date.UTC(2024, 0, 1) + i * 3_600_000).toISOString(),
      files: [],
      price_history: [],
    }
    out.push({
      ...book,
      coverDataUrl: hasCover ? svgDataUrl(coverSvg(title, author, color)) : null,
    })
  }
  return out
}
