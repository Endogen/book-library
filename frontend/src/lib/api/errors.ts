import { z } from "zod"

/** Typed error for every failed API interaction (HTTP, network, contract violation). */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: Record<string, unknown>

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
    this.details = details
  }

  get isUnauthorized() {
    return this.status === 401
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError
}

/** Parses a response body as JSON; an empty or non-JSON body (a proxy's HTML error page) is `undefined`. */
export function parseJsonBody(text: string): unknown {
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const contractErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
})

const fastApiValidationSchema = z.object({
  detail: z.array(z.object({ loc: z.array(z.union([z.string(), z.number()])).optional(), msg: z.string() })),
})

/** Turns a failed response body into an ApiError, tolerating non-contract bodies. */
export function errorFromBody(status: number, body: unknown): ApiError {
  const contract = contractErrorSchema.safeParse(body)
  if (contract.success) {
    const { code, message, details } = contract.data.error
    return new ApiError(status, code, message, details)
  }
  const validation = fastApiValidationSchema.safeParse(body)
  if (validation.success) {
    const message = validation.data.detail.map((d) => `${d.loc?.slice(1).join(".") || "body"}: ${d.msg}`).join("; ")
    return new ApiError(status, "validation_error", message, { detail: validation.data.detail })
  }
  return new ApiError(status, `http_${status}`, `Request failed with status ${status}`)
}
