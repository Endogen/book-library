import { z } from "zod"
import { nullableString } from "./common"

export const VIEWS = ["list", "shelf", "library"] as const
export const viewSchema = z.enum(VIEWS)
export type ViewMode = z.infer<typeof viewSchema>

/** `GET /settings`: nested shape of the backend (`app_settings` keys `ui.columns`, ... flattened server-side). */
export const settingsSchema = z.object({
  ui: z
    .object({
      columns: z.array(z.string()).default([]),
      default_view: viewSchema.default("shelf"),
    })
    .default({ columns: [], default_view: "shelf" }),
  currency: z.string().default("EUR"),
  locale: z.string().default("en"),
})
export type AppSettings = z.infer<typeof settingsSchema>

/** `PUT /settings` is a partial merge; unknown keys are rejected (422) by the backend. */
export type AppSettingsUpdate = { ui?: Partial<AppSettings["ui"]>; currency?: string; locale?: string }

export const apiTokenSchema = z.object({
  id: z.string(),
  name: z.string(),
  created_at: z.string(),
  last_used_at: nullableString,
  revoked_at: nullableString,
})
export type ApiToken = z.infer<typeof apiTokenSchema>
export const apiTokensSchema = z.array(apiTokenSchema)
/** Plaintext is returned once, on creation only. */
export const createdTokenSchema = apiTokenSchema.extend({ token: z.string() })
export type CreatedToken = z.infer<typeof createdTokenSchema>

export const authStateSchema = z.object({
  authenticated: z.boolean(),
  setup_required: z.boolean().default(false),
})
export type AuthState = z.infer<typeof authStateSchema>

export const healthSchema = z.object({ status: z.string(), db: z.string().optional() })

export const importResultSchema = z.object({
  imported: z.number().int().default(0),
  skipped: z.number().int().default(0),
  updated: z.number().int().default(0),
  conflicts: z.array(z.object({ title: z.string(), reason: z.string() })).default([]),
  errors: z.array(z.union([z.string(), z.record(z.string(), z.unknown())])).default([]),
})
export type ImportResult = z.infer<typeof importResultSchema>
export type ImportStrategy = "skip" | "update"
