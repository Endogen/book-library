"use client"

import { AlertTriangle, ArrowRight, Eye, RotateCcw } from "lucide-react"
import { useCallback, useEffect, useReducer, useRef } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useImportCsv, useImportFile } from "@/lib/api/hooks"
import { FieldGroup } from "@/components/codex/FormBlocks"
import { pluralize } from "@/lib/format"
import { isAbort, type UploadProgress } from "@/lib/upload"
import { Dropzone } from "./dropzone"
import { checkImportFile, type ImportKind } from "./file-check"
import { canConfirm, canPreview, initialFlow, reduceFlow, type FlowAction, type FlowState } from "./import-flow"
import { ImportOptionsForm, StepIndicator, TemplateLink, UploadProgressBlock } from "./import-parts"
import { IssueReport, PreviewTable, ResultSummary } from "./import-preview"

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.")

/** Runs the dry run / real import for either kind and feeds the wizard reducer. */
function useImportRunner(kind: ImportKind) {
  const [state, dispatch] = useReducer(reduceFlow, initialFlow)
  const codex = useImportFile()
  const csv = useImportCsv()
  const controller = useRef<AbortController | null>(null)

  // Leaving the page cancels the upload; whatever the dead run still reports is dropped.
  useEffect(
    () => () => {
      controller.current?.abort()
      controller.current = null
    },
    [],
  )

  const run = useCallback(
    async (dryRun: boolean, current: FlowState) => {
      if (!current.file) return
      const abort = new AbortController()
      controller.current = abort
      const send = (action: FlowAction) => controller.current === abort && dispatch(action)
      send({ type: dryRun ? "preview-start" : "import-start" })
      const common = { file: current.file, dryRun, strategy: current.options.strategy, signal: abort.signal, onProgress: (progress: UploadProgress) => send({ type: "progress", progress }) }
      try {
        const result = kind === "codex" ? await codex.mutateAsync({ ...common, includeSettings: current.options.includeSettings }) : await csv.mutateAsync({ ...common, source: current.options.source })
        send({ type: dryRun ? "preview-ok" : "import-ok", result })
      } catch (error) {
        // A cancelled run goes back to where it started, without an error banner.
        send(isAbort(error) ? { type: "fail", error: "" } : { type: "fail", error: messageOf(error) })
      }
    },
    [kind, codex, csv],
  )

  const pick = (file: File) => {
    const check = checkImportFile(file, kind)
    dispatch(check.ok ? { type: "pick", file, warning: check.warning } : { type: "reject", reason: check.error })
  }
  return { state, dispatch, run, pick, cancel: () => controller.current?.abort() }
}

function ErrorBanner({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <Alert variant="destructive">
      <AlertTitle>That did not work</AlertTitle>
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  )
}

function WarningBanner({ warning }: { warning: string | null }) {
  if (!warning) return null
  return (
    <Alert>
      <AlertTriangle aria-hidden="true" />
      <AlertTitle>Heads up</AlertTitle>
      <AlertDescription>{warning}</AlertDescription>
    </Alert>
  )
}

function ConfirmBar({ state, onConfirm, onBack }: { state: FlowState; onConfirm: () => void; onBack: () => void }) {
  const preview = state.preview
  if (!preview) return null
  const changes = preview.imported + preview.updated
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" size="lg" onClick={onConfirm} disabled={!canConfirm(state)}>
        {changes === 0 ? "Nothing to import" : `Import ${pluralize(changes, "book")}`} <ArrowRight aria-hidden="true" />
      </Button>
      <Button type="button" variant="ghost" onClick={onBack}>
        Change file or options
      </Button>
    </div>
  )
}

type Runner = ReturnType<typeof useImportRunner>

function DoneStep({ state, onReset }: { state: FlowState; onReset: () => void }) {
  if (!state.result) return null
  return (
    <div className="grid grid-cols-1 gap-6">
      <StepIndicator phase="done" />
      <ResultSummary result={state.result} />
      <IssueReport result={state.result} fileName={state.file?.name ?? "import"} />
      <div>
        <Button type="button" variant="outline" onClick={onReset}>
          <RotateCcw aria-hidden="true" /> Import another file
        </Button>
      </div>
    </div>
  )
}

function FileStep({ kind, runner }: { kind: ImportKind; runner: Runner }) {
  const { state, dispatch, pick } = runner
  const busy = state.phase === "previewing" || state.phase === "importing"
  const csv = kind === "csv"
  return (
    <FieldGroup
      title={csv ? "Choose a CSV file" : "Choose a .codex archive"}
      description={csv ? "Goodreads exports work as they are. Anything else, start from the template." : "Importing is safe to repeat: books already in your library are skipped or updated, never duplicated."}
    >
      <Dropzone kind={kind} file={state.file} disabled={busy} error={state.fileError} onFile={pick} onClear={() => dispatch({ type: "reset" })} />
      {csv && <TemplateLink />}
      <WarningBanner warning={state.warning} />
    </FieldGroup>
  )
}

function PreviewStep({ kind, runner }: { kind: ImportKind; runner: Runner }) {
  const { state, run, cancel } = runner
  const { file, preview } = state
  if (!file) return null
  return (
    <FieldGroup title="Preview" description="A dry run shows exactly what would change. Nothing is saved until you confirm.">
      {state.phase === "previewing" ? (
        <UploadProgressBlock progress={state.progress} label="Checking the file" onCancel={cancel} />
      ) : (
        <div>
          <Button type="button" variant={preview ? "outline" : "default"} onClick={() => run(true, state)} disabled={!canPreview(state)}>
            <Eye aria-hidden="true" /> {preview ? "Preview again" : "Preview the import"}
          </Button>
        </div>
      )}
      <ErrorBanner error={state.error} />
      {preview && state.phase !== "previewing" && (
        <div className="grid grid-cols-1 gap-5">
          <ResultSummary result={preview} />
          <IssueReport result={preview} fileName={file.name} />
          <PreviewTable result={preview} file={file} showCovers={kind === "codex"} />
        </div>
      )}
    </FieldGroup>
  )
}

function ImportStep({ runner }: { runner: Runner }) {
  const { state, dispatch, run, cancel } = runner
  if (state.phase === "importing") {
    return (
      <div className="grid grid-cols-1 gap-3">
        <UploadProgressBlock progress={state.progress} label="Importing" onCancel={cancel} cancellableWhileProcessing={false} />
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner /> Keep this page open until the import finishes.
        </p>
      </div>
    )
  }
  if (state.phase !== "previewed") return null
  return <ConfirmBar state={state} onConfirm={() => run(false, state)} onBack={() => dispatch({ type: "reset" })} />
}

/** The import wizard for `.codex` archives and CSV files: file, mandatory preview, then the real import. */
export function ImportPanel({ kind }: { kind: ImportKind }) {
  const runner = useImportRunner(kind)
  const { state, dispatch } = runner
  if (state.phase === "done") return <DoneStep state={state} onReset={() => dispatch({ type: "reset" })} />
  const busy = state.phase === "previewing" || state.phase === "importing"
  return (
    <div className="grid grid-cols-1 gap-6">
      <StepIndicator phase={state.phase} />
      <FileStep kind={kind} runner={runner} />
      {state.file && (
        <FieldGroup title="Options">
          <ImportOptionsForm kind={kind} options={state.options} disabled={busy} onChange={(patch) => dispatch({ type: "option", patch })} />
        </FieldGroup>
      )}
      <PreviewStep kind={kind} runner={runner} />
      <ImportStep runner={runner} />
    </div>
  )
}
