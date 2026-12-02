/** Widget gallery (one starter per widget type) and dashboard templates, expressed as plain widget specs. */
import type { AnalyticsQuery, Widget } from "@/lib/api/schemas/analytics"
import { appendWidget } from "./dashboard-edit"
import { placeWidget, type NewWidget } from "./widget-factory"

const q = (query: AnalyticsQuery): AnalyticsQuery => query
const top = (dimension: string, limit: number): AnalyticsQuery => q({ measures: ["books"], dimensions: [dimension], sort: [{ by: "books", dir: "desc" }], limit })
const monthly = (measure: string, field: string): AnalyticsQuery => q({ measures: [measure], dimensions: [field], time_grain: "month", date_range: "last_12m", date_field: field })

export interface GalleryEntry {
  type: NewWidget["type"]
  label: string
  description: string
  spec: NewWidget
}

const entry = (type: NewWidget["type"], label: string, description: string, title: string, query?: AnalyticsQuery, viz?: Record<string, unknown>): GalleryEntry => ({ type, label, description, spec: { type, title, query, viz } })

export const GALLERY: GalleryEntry[] = [
  entry("kpi", "Number", "One figure, with its change and a sparkline.", "Books in the library", q({ measures: ["books"] })),
  entry("bar", "Bars", "Compare categories, longest first.", "Top categories", top("category", 8)),
  entry("column", "Columns", "Compare an ordered scale, such as decades.", "Books by decade", q({ measures: ["books"], dimensions: ["published_decade"] })),
  entry("line", "Line", "A trend over time, gaps filled.", "Books finished per month", monthly("books_read", "finished_at")),
  entry("area", "Area", "A trend with volume.", "Books added per month", monthly("books", "added_at")),
  entry("donut", "Donut", "Share of the whole, a few slices.", "Reading status", q({ measures: ["books"], dimensions: ["read_status"] })),
  entry("pie", "Pie", "Share of the whole, a few slices.", "Books by language", top("language", 6)),
  entry("treemap", "Treemap", "Many categories as area.", "Categories at a glance", top("category", 14)),
  entry("scatter", "Scatter", "Two measures per item; a third sets the size.", "Books against rating by author", q({ measures: ["books", "avg_rating"], dimensions: ["author"], limit: 30 })),
  entry("heatmap", "Heatmap", "Two dimensions as a grid of intensity.", "When books are added", q({ measures: ["books"], dimensions: ["added_weekday", "added_month"] })),
  entry("histogram", "Histogram", "How a number is distributed.", "Page counts", q({ measures: ["books"], dimensions: ["pages"] })),
  entry("radar", "Radar", "A profile across a few categories.", "Category profile", top("category", 6)),
  entry("table", "Table", "Sortable rows, paged.", "Authors in detail", q({ measures: ["books", "pages", "avg_rating"], dimensions: ["author"], sort: [{ by: "books", dir: "desc" }], limit: 50 })),
  entry("pivot", "Pivot", "A cross-tab with totals and shading.", "Category by reading status", q({ measures: ["books"], dimensions: ["category", "read_status"] })),
  entry("leaderboard", "Ranking", "Top items with inline bars.", "Most-collected authors", top("author", 10)),
  entry("insight", "Insights", "The engine's plain-language findings.", "Insights", undefined, { limit: 6 }),
  entry("text", "Text", "A note or a heading, in light markdown.", "Notes", undefined, { markdown: "Write a **note** for this dashboard." }),
]

export const galleryEntry = (type: GalleryEntry["type"]): GalleryEntry => GALLERY.find((g) => g.type === type) ?? GALLERY[1]

/* ---------------------------------------------------------------- templates */

export interface DashboardTemplate {
  id: string
  name: string
  description: string
  specs: NewWidget[]
}

const kpi = (title: string, measure: string, extra: AnalyticsQuery = {}): NewWidget => ({ type: "kpi", title, query: q({ measures: [measure], ...extra }) })

export const TEMPLATES: DashboardTemplate[] = [
  { id: "blank", name: "Blank", description: "An empty canvas. Add widgets from the gallery.", specs: [] },
  {
    id: "reading",
    name: "Reading habits",
    description: "Books and pages finished, pace over the year, how long a book takes.",
    specs: [
      kpi("Books read (12 months)", "books_read", { date_range: "last_12m", date_field: "finished_at", compare: "previous_period" }),
      kpi("Pages read (12 months)", "pages_read", { date_range: "last_12m", date_field: "finished_at", compare: "previous_period" }),
      kpi("Completion rate", "completion_rate"),
      kpi("Days to finish a book", "avg_days_to_finish", { date_range: "last_12m", date_field: "finished_at" }),
      { type: "line", title: "Books finished per month", query: monthly("books_read", "finished_at") },
      { type: "donut", title: "Reading status", query: q({ measures: ["books"], dimensions: ["read_status"] }) },
    ],
  },
  {
    id: "collection",
    name: "Collection snapshot",
    description: "Size, value and makeup of the library.",
    specs: [
      kpi("Books", "books"),
      kpi("Collection value", "live_value"),
      kpi("Spent", "spent"),
      kpi("Average rating", "avg_rating"),
      { type: "area", title: "Books added per month", query: monthly("books", "added_at") },
      { type: "treemap", title: "Categories", query: top("category", 14) },
      { type: "leaderboard", title: "Most-collected authors", query: top("author", 10) },
    ],
  },
]

export const templateById = (id: string): DashboardTemplate => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0]

/** The template's widgets laid out on the grid, ready to save. */
export function widgetsFromTemplate(template: DashboardTemplate): Widget[] {
  return template.specs.reduce<Widget[]>((acc, spec) => appendWidget(acc, placeWidget(acc, spec)), [])
}
