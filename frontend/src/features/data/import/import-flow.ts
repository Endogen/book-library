import type { CsvSource, ImportResult, ImportStrategy } from "@/lib/api/schemas"
import type { UploadProgress } from "@/lib/upload"
import { changeCount } from "./import-result"

/**
 * Import wizard state. The dry run is MANDATORY: `canConfirm` is only true for a preview of the
 * current file and options that would change something. Any edit that makes the preview stale discards it.
 */
export type Phase = "idle" | "ready" | "previewing" | "previewed" | "importing" | "done"

export interface FlowOptions {
  strategy: ImportStrategy
  includeSettings: boolean
  source: CsvSource
}

export interface FlowState {
  phase: Phase
  file: File | null
  options: FlowOptions
  preview: ImportResult | null
  result: ImportResult | null
  progress: UploadProgress | null
  /** Why the last attempt to pick a file failed. */
  fileError: string | null
  /** Why the last dry run or import failed. */
  error: string | null
  warning: string | null
}

export const initialFlow: FlowState = {
  phase: "idle",
  file: null,
  options: { strategy: "skip", includeSettings: false, source: "auto" },
  preview: null,
  result: null,
  progress: null,
  fileError: null,
  error: null,
  warning: null,
}

export type FlowAction =
  | { type: "pick"; file: File; warning?: string }
  | { type: "reject"; reason: string }
  | { type: "option"; patch: Partial<FlowOptions> }
  | { type: "preview-start" }
  | { type: "preview-ok"; result: ImportResult }
  | { type: "import-start" }
  | { type: "import-ok"; result: ImportResult }
  | { type: "progress"; progress: UploadProgress }
  | { type: "fail"; error: string }
  | { type: "reset" }

const stale = (s: FlowState): FlowState => ({ ...s, phase: s.file ? "ready" : "idle", preview: null, result: null, progress: null, error: null })

type Handlers = { [K in FlowAction["type"]]: (state: FlowState, action: Extract<FlowAction, { type: K }>) => FlowState }

const HANDLERS: Handlers = {
  pick: (s, a) => ({ ...stale({ ...s, file: a.file }), fileError: null, warning: a.warning ?? null }),
  reject: (s, a) => ({ ...s, fileError: a.reason }),
  option: (s, a) => ({ ...stale({ ...s, options: { ...s.options, ...a.patch } }), warning: s.warning }),
  "preview-start": (s) => ({ ...s, phase: "previewing", error: null, progress: null }),
  "preview-ok": (s, a) => ({ ...s, phase: "previewed", preview: a.result, progress: null, error: null }),
  "import-start": (s) => ({ ...s, phase: "importing", error: null, progress: null }),
  "import-ok": (s, a) => ({ ...s, phase: "done", result: a.result, progress: null }),
  progress: (s, a) => ({ ...s, progress: a.progress }),
  // A failed import returns to the preview it came from; a failed dry run to the file picker.
  fail: (s, a) => ({ ...s, phase: s.preview ? "previewed" : "ready", progress: null, error: a.error }),
  reset: (s) => ({ ...initialFlow, options: s.options }),
}

export function reduceFlow(state: FlowState, action: FlowAction): FlowState {
  const handler = HANDLERS[action.type] as (s: FlowState, a: FlowAction) => FlowState
  return handler(state, action)
}

export const canPreview = (s: FlowState) => s.file !== null && (s.phase === "ready" || s.phase === "previewed")

export const canConfirm = (s: FlowState) =>
  s.phase === "previewed" && s.preview !== null && changeCount(s.preview) > 0
