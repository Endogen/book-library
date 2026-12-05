"use client"

import { Camera, Crop, ImagePlus, Link2, Trash2, Upload } from "lucide-react"
import { useId, useRef, useState, type ChangeEvent, type ClipboardEvent, type DragEvent } from "react"
import { GeneratedCover } from "@/components/codex/GeneratedCover"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { sizeProblem } from "@/lib/upload"
import { cn } from "@/lib/utils"
import { CoverEditor } from "./cover-editor"
import { NO_COVER, coverFileProblem, coverPreview, fileCover, isHttpUrl, releaseCover, remoteCover, sameCover, type CoverState } from "./cover"

/** A ready-made cover offered next to the current one (the photo just taken, a provider's picture). */
export interface CoverChoice {
  label: string
  cover: CoverState
}

interface CoverFieldProps {
  value: CoverState
  onChange: (next: CoverState) => void
  title: string
  authors: string[]
  choices?: CoverChoice[]
  /** Open the crop/rotate editor on the first render with the picture `value` holds (a picture shared from another app). */
  startEditing?: boolean
}

async function blobOf(cover: CoverState): Promise<Blob | null> {
  if (cover.kind === "file") return cover.blob
  const src = coverPreview(cover, 1200)
  if (!src || cover.kind === "remote") return null
  const res = await fetch(src, { credentials: "include" })
  return res.ok ? res.blob() : null
}

const STATUS_TEXT: Record<CoverState["kind"], string> = {
  none: "No cover yet. The library shows a typographic one until you add a picture.",
  existing: "The cover saved with this book.",
  remote: "This cover will be fetched from its web address when you save.",
  file: "",
}

function statusText(value: CoverState, previewFailed: boolean): string {
  if (value.kind === "file") return `${value.name} will be uploaded when you save.`
  if (value.kind === "remote" && previewFailed) return "Could not preview that address here; the server will try to fetch it when you save."
  return STATUS_TEXT[value.kind]
}

interface PreviewProps {
  value: CoverState
  title: string
  authors: string[]
  dragging: boolean
  failed: boolean
  onFailed: () => void
  handlers: { onDragOver: (e: DragEvent) => void; onDragLeave: () => void; onDrop: (e: DragEvent) => void }
}

function Preview({ value, title, authors, dragging, failed, onFailed, handlers }: PreviewProps) {
  const preview = coverPreview(value)
  return (
    <div
      {...handlers}
      className={cn("relative mx-auto aspect-[2/3] w-40 overflow-hidden border border-rule-strong bg-muted shadow-paper transition-[outline-color]", dragging && "outline-2 outline-offset-2 outline-brass outline-dashed")}
      data-testid="cover-preview"
    >
      {preview && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- blob/remote/backend preview of a user-chosen picture
        <img src={preview} alt="Chosen cover" className="size-full object-cover" onError={onFailed} />
      ) : (
        <GeneratedCover book={{ title: title || "Untitled", authors, spine_color: null }} />
      )}
      {dragging && <div className="absolute inset-0 flex items-center justify-center bg-ink/60 p-3 text-center text-sm text-white">Drop the picture here</div>}
    </div>
  )
}

function UrlInput({ onUse, onInvalid }: { onUse: (url: string) => void; onInvalid: () => void }) {
  const id = useId()
  const [url, setUrl] = useState("")
  const submit = () => {
    if (!isHttpUrl(url)) return onInvalid()
    onUse(url.trim())
    setUrl("")
  }
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-[0.8125rem] font-medium">
        Or use a web address
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            e.preventDefault()
            submit()
          }}
          inputMode="url"
          type="url"
          placeholder="https://example.org/cover.jpg"
          className="touch:h-12"
        />
        <Button type="button" variant="secondary" onClick={submit} className="touch:h-12">
          <Link2 aria-hidden="true" /> Use
        </Button>
      </div>
    </div>
  )
}

function Choices({ choices, value, onPick }: { choices: CoverChoice[]; value: CoverState; onPick: (cover: CoverState) => void }) {
  return (
    <div className="space-y-1.5" data-testid="cover-choices">
      <p className="text-[0.8125rem] font-medium">Other covers on offer</p>
      <ul className="flex flex-wrap gap-2">
        {choices.map(({ label, cover }) => {
          const src = coverPreview(cover, 160)
          const active = sameCover(cover, value)
          return (
            <li key={label}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onPick(cover)}
                className={cn("flex min-h-11 items-center gap-2 border p-1.5 pr-3 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring", active ? "border-brass bg-brass/10" : "border-border hover:bg-accent")}
              >
                {src && (
                  // eslint-disable-next-line @next/next/no-img-element -- candidate cover thumbnail
                  <img src={src} alt="" className="h-12 w-8 border border-rule-strong object-cover" />
                )}
                {label}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Cover management: pick, take a photo, paste an address, drop or paste an image, crop/rotate, remove. */
export function CoverField({ value, onChange, title, authors, choices = [], startEditing = false }: CoverFieldProps) {
  const fileId = useId()
  const cameraId = useId()
  const [dragging, setDragging] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [editing, setEditing] = useState<Blob | null>(() => (startEditing && value.kind === "file" ? value.blob : null))
  const [previewFailed, setPreviewFailed] = useState(false)
  const previous = useRef<CoverState>(value)

  const replace = (next: CoverState) => {
    if (previous.current !== next && !choices.some((c) => c.cover === previous.current)) releaseCover(previous.current)
    previous.current = next
    setPreviewFailed(false)
    onChange(next)
  }

  const accept = (file: File | undefined | null) => {
    if (!file) return
    const bad = coverFileProblem(file) ?? sizeProblem(file)
    setProblem(bad)
    if (!bad) replace(fileCover(file, file.name))
  }

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    accept(event.target.files?.[0])
    event.target.value = ""
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const dropped = event.dataTransfer.getData("text/uri-list") || event.dataTransfer.getData("text/plain")
    if (event.dataTransfer.files[0]) accept(event.dataTransfer.files[0])
    else if (isHttpUrl(dropped)) replace(remoteCover(dropped.trim()))
  }

  const onPaste = (event: ClipboardEvent) => {
    const image = [...event.clipboardData.files].find((f) => f.type.startsWith("image/"))
    const text = event.clipboardData.getData("text")
    if (image) {
      event.preventDefault()
      accept(image)
    } else if (isHttpUrl(text) && !(event.target instanceof HTMLInputElement)) {
      event.preventDefault()
      replace(remoteCover(text.trim()))
    }
  }

  const openEditor = async () => {
    const blob = await blobOf(value).catch(() => null)
    if (blob) setEditing(blob)
    else setProblem("This cover lives on another site and cannot be edited here. Upload the picture instead to crop or rotate it.")
  }

  const canEdit = value.kind === "file" || value.kind === "existing"
  const handlers = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault()
      setDragging(true)
    },
    onDragLeave: () => setDragging(false),
    onDrop,
  }

  return (
    <div className="grid gap-5 sm:grid-cols-[10rem_1fr]" onPaste={onPaste}>
      <Preview value={value} title={title} authors={authors} dragging={dragging} failed={previewFailed} onFailed={() => setPreviewFailed(true)} handlers={handlers} />
      <div className="min-w-0 space-y-4">
        <p className="text-sm text-muted-foreground" data-testid="cover-status">
          {statusText(value, previewFailed)}
        </p>
        {choices.length > 0 && <Choices choices={choices} value={value} onPick={replace} />}
        <div className="flex flex-wrap gap-2">
          <input id={fileId} type="file" accept="image/*" className="sr-only" onChange={onPick} data-testid="cover-file-input" />
          <Button type="button" variant="outline" nativeButton={false} render={<label htmlFor={fileId} />} className="cursor-pointer">
            <Upload aria-hidden="true" /> Upload a picture
          </Button>
          <input id={cameraId} type="file" accept="image/*" capture="environment" className="sr-only" onChange={onPick} />
          <Button type="button" variant="outline" nativeButton={false} render={<label htmlFor={cameraId} />} className="hidden cursor-pointer touch:inline-flex">
            <Camera aria-hidden="true" /> Take a photo
          </Button>
          {canEdit && (
            <Button type="button" variant="outline" onClick={openEditor}>
              <Crop aria-hidden="true" /> Crop or rotate
            </Button>
          )}
          {value.kind !== "none" && (
            <Button type="button" variant="ghost" className="text-destructive" onClick={() => replace(NO_COVER)}>
              <Trash2 aria-hidden="true" /> Remove
            </Button>
          )}
        </div>
        <UrlInput
          onUse={(url) => {
            setProblem(null)
            replace(remoteCover(url))
          }}
          onInvalid={() => setProblem("Paste a full web address that starts with https://")}
        />
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ImagePlus className="size-3.5" aria-hidden="true" /> You can also drop a picture here or paste one from the clipboard.
        </p>
        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
      </div>
      <CoverEditor blob={editing} open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} onApply={(blob) => replace(fileCover(blob, "cover.jpg"))} />
    </div>
  )
}
