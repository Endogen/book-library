import type { CsvSource, ImportResult, ImportStrategy } from "@/lib/api/schemas"
import type { UploadProgress } from "@/lib/api/transfer"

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

export function reduceFlow(state: FlowState, action: FlowAction): FlowState {
  switch (action.type) {
    case "pick":
      return { ...stale({ ...state, file: action.file }), fileError: null, warning: action.warning ?? null }
    case "reject":
      return { ...state, fileError: action.reason }
    case "option":
      return { ...stale({ ...state, options: { ...state.options, ...action.patch } }), warning: state.warning }
    case "preview-start":
      return { ...state, phase: "previewing", error: null, progress: null }
    case "preview-ok":
      return { ...state, phase: "previewed", preview: action.result, progress: null, error: null }
    case "import-start":
      return { ...state, phase: "importing", error: null, progress: null }
    case "import-ok":
      return { ...state, phase: "done", result: action.result, progress: null }
    case "progress":
      return { ...state, progress: action.progress }
    case "fail":
      // A failed import returns to the preview it came from; a failed dry run to the file picker.
      return { ...state, phase: state.preview ? "previewed" : "ready", progress: null, error: action.error }
    case "reset":
      return { ...initialFlow, options: state.options }
  }
}

export const canPreview = (s: FlowState) => s.file !== null && (s.phase === "ready" || s.phase === "previewed")

export const canConfirm = (s: FlowState) =>
  s.phase === "previewed" && s.preview !== null && s.preview.imported + s.preview.updated > 0
