import { describe, expect, it } from "vitest"
import type { z } from "zod"
import * as gen from "../generated/zod.gen"
import * as hand from "./index"
import { compareRequestShapes, compareShapes, describe as shapeOf } from "./schema-shape"

const RESPONSES: [string, z.core.$ZodType, z.core.$ZodType][] = [
  ["bookSummary", hand.bookSummarySchema, gen.zBookSummary],
  ["book", hand.bookSchema, gen.zBookOut],
  ["bookFileMeta", hand.bookFileMetaSchema, gen.zBookFileMeta],
  ["pricePoint", hand.pricePointSchema, gen.zPricePoint],
  ["bookPage", hand.bookPageSchema, gen.zBookPage],
  ["bookIds", hand.bookIdsSchema, gen.zBookIds],
  ["bulkTagResult", hand.bulkTagResultSchema, gen.zBulkTagResult],
  ["bulkDeleteResult", hand.bulkDeleteResultSchema, gen.zBulkDeleteResult],
  ["dimensions", hand.dimensionsSchema, gen.zDimensions],
  ["facets", hand.facetsSchema, gen.zFacets],
  ["liveRefresh", hand.liveRefreshSchema, gen.zLiveRefresh],
  ["provider", hand.providerSchema, gen.zProviderOut],
  ["bookCandidate", hand.bookCandidateSchema, gen.zBookCandidateOutput],
  ["barcodeLookup", hand.barcodeLookupSchema, gen.zBarcodeLookup],
  ["textLookup", hand.textLookupSchema, gen.zTextLookup],
  ["settings", hand.settingsSchema, gen.zSiteSettings],
  ["apiToken", hand.apiTokenSchema, gen.zTokenOut],
  ["createdToken", hand.createdTokenSchema, gen.zTokenCreated],
  ["authState", hand.authStateSchema, gen.zMeResponse],
  ["importResult", hand.importResultSchema, gen.zImportResult],
  ["imageUpload", hand.imageUploadSchema, gen.zImageOut],
  ["measure", hand.measureSchema, gen.zMeasureInfo],
  ["dimension", hand.dimensionSchema, gen.zDimensionInfo],
  ["fieldInfo", hand.fieldInfoSchema, gen.zFieldInfo],
  ["analyticsCatalog", hand.analyticsCatalogSchema, gen.zCatalogResponse],
  ["column", hand.columnSchema, gen.zColumnInfo],
  ["analyticsQueryResult", hand.analyticsQueryResultSchema, gen.zQueryResult],
  ["analyticsQuery", hand.analyticsQuerySchema, gen.zAnalyticsQueryOutput],
  ["insight", hand.insightSchema, gen.zInsight],
  ["insights", hand.insightsSchema, gen.zInsightsResponse],
  ["healthCheck", hand.healthCheckSchema, gen.zHealthCheck],
  ["healthReport", hand.healthReportSchema, gen.zHealthReport],
  ["goalProgress", hand.goalProgressSchema, gen.zGoalProgress],
  ["goals", hand.goalsSchema, gen.zGoalsResponse],
  ["layout", hand.layoutSchema, gen.zLayout],
  ["dashboard", hand.dashboardSchema, gen.zDashboardOut],
  ["wishItem", hand.wishItemSchema, gen.zWishOut],
  ["wishPage", hand.wishPageSchema, gen.zWishPage],
  ["wishMatches", hand.wishMatchesSchema, gen.zWishMatches],
  ["wishLiveRefresh", hand.wishLiveRefreshSchema, gen.zWishLiveRefresh],
  ["reading", hand.readingSchema, gen.zReadingOut],
  ["loan", hand.loanSchema, gen.zLoanOut],
  ["quote", hand.quoteSchema, gen.zQuoteOut],
  ["recordBook", hand.recordBookSchema, gen.zBookRef],
  ["loanWithBook", hand.loanWithBookSchema, gen.zLoanWithBook],
  ["quoteWithBook", hand.quoteWithBookSchema, gen.zQuoteWithBook],
  ["loanPage", hand.loanPageSchema, gen.zLoanPage],
  ["quotePage", hand.quotePageSchema, gen.zQuotePage],
]

const REQUESTS: [string, z.core.$ZodType, z.core.$ZodType][] = [
  ["bookInput", hand.bookInputSchema, gen.zBookCreate],
  ["providerUpdate", hand.providerUpdateSchema, gen.zProviderUpdate],
  ["goalsInput", hand.goalsInputSchema, gen.zGoalsInput],
  ["wishInput", hand.wishInputSchema, gen.zWishCreate],
]

/**
 * Drift guard. `../generated/zod.gen.ts` is generated from the backend's OpenAPI (`npm run api:generate`); the schemas
 * in `./` are hand-kept because they add app logic (defaults, Decimal coercion, transforms). Every response model that
 * has a hand-kept twin must keep the same keys, enum values and kinds, accept `null` wherever the backend may send it,
 * and not require a key the backend may omit. A backend model that gains or loses a field fails here until the
 * hand-kept schema follows. Add a new pair below when a new model gets a hand-kept schema.
 */
describe("drift: hand-kept responses vs the OpenAPI-generated schemas", () => {
  it.each(RESPONSES)("%s", (_name, handKept, generated) => {
    expect(compareShapes(shapeOf(handKept), shapeOf(generated))).toEqual([])
  })
})
describe("drift: hand-kept requests", () => {
  it.each(REQUESTS)("%s", (_name, handKept, generated) => {
    expect(compareRequestShapes(shapeOf(handKept), shapeOf(generated))).toEqual([])
  })
})

describe("drift: dashboard widgets", () => {
  const MEMBERS = [
    gen.zKpiWidgetOutput, gen.zBarWidgetOutput, gen.zColumnWidgetOutput, gen.zLineWidgetOutput, gen.zAreaWidgetOutput,
    gen.zPieWidgetOutput, gen.zDonutWidgetOutput, gen.zTreemapWidgetOutput, gen.zScatterWidgetOutput, gen.zHeatmapWidgetOutput,
    gen.zHistogramWidgetOutput, gen.zRadarWidgetOutput, gen.zTableWidgetOutput, gen.zPivotWidgetOutput, gen.zLeaderboardWidgetOutput,
    gen.zInsightWidget, gen.zTextWidget,
  ].map((member) => shapeOf(member).keys ?? {})
  const widget = shapeOf(hand.widgetSchema).keys ?? {}

  it("the hand-kept widget has exactly the keys any backend widget type has", () => {
    const backendKeys = [...new Set(MEMBERS.flatMap((keys) => Object.keys(keys)))].sort()
    expect(Object.keys(widget).sort()).toEqual(backendKeys)
  })

  it("lists exactly the widget types the backend knows", () => {
    expect([...hand.WIDGET_TYPES].sort()).toEqual(MEMBERS.flatMap((keys) => keys.type.values ?? []).sort())
  })
})
