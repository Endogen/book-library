"use client"

import { Camera, ImagePlus, Images, Lightbulb } from "lucide-react"
import { useId, useState, type ChangeEvent, type DragEvent } from "react"
import { Button } from "@/components/ui/button"
import { useHydrated } from "@/hooks/use-hydrated"
import { cn } from "@/lib/utils"
import { LiveCapture } from "./live-capture"

const MAX_BYTES = 25 * 1024 * 1024

interface CaptureStepProps {
  onPhoto: (photo: File) => void
  /** A problem found before this step showed (a shared picture that could not be used); the step's own replaces it. */
  notice?: string | null
}

/** Why a file cannot be used, or null. */
export function photoProblem(file: File): string | null {
  if (!file.type.startsWith("image/")) return `${file.name || "That file"} is not a picture. Choose a JPG, PNG or WebP image.`
  if (file.size > MAX_BYTES) return "That picture is larger than 25 MB. Take a smaller one."
  return null
}

const canUseCamera = (): boolean => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia

function Tips() {
  return (
    <aside className="flex gap-3 border border-border bg-paper-raised p-4 text-sm text-muted-foreground">
      <Lightbulb className="mt-0.5 size-4 shrink-0 text-brass-text" aria-hidden="true" />
      <ul className="space-y-1">
        <li>Photograph the front cover, filling the frame, with the type upright.</li>
        <li>Avoid glare from lamps and windows; a plain surface behind helps.</li>
        <li>Nothing leaves your device for reading: the title is recognised in your browser.</li>
      </ul>
    </aside>
  )
}

/** Step one: take, pick or drop a cover photo. */
export function CaptureStep({ onPhoto, notice = null }: CaptureStepProps) {
  const takeId = useId()
  const pickId = useId()
  const [problem, setProblem] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const [over, setOver] = useState(false)
  const hydrated = useHydrated()

  const accept = (file: File | undefined) => {
    if (!file) return
    const issue = photoProblem(file)
    setProblem(issue)
    if (!issue) onPhoto(file)
  }
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    accept(file)
  }
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    accept(event.dataTransfer.files[0])
  }

  return (
    <div className="space-y-5">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn("grid gap-3 border-2 border-dashed p-4 transition-colors sm:grid-cols-2 sm:p-6", over ? "border-brass bg-brass/10" : "border-border bg-card")}
        data-testid="capture-zone"
      >
        <input id={takeId} type="file" accept="image/*" capture="environment" className="sr-only" onChange={onChange} data-testid="photo-capture-input" />
        <input id={pickId} type="file" accept="image/*" className="sr-only" onChange={onChange} data-testid="photo-upload-input" />
        <Button size="lg" variant="brass" className="min-h-16 cursor-pointer text-base" nativeButton={false} render={<label htmlFor={takeId} />}>
          <Camera aria-hidden="true" /> Take a photo
        </Button>
        <Button size="lg" variant="outline" className="min-h-16 cursor-pointer text-base" nativeButton={false} render={<label htmlFor={pickId} />}>
          <Images aria-hidden="true" /> Choose a picture
        </Button>
        {hydrated && canUseCamera() && (
          <Button type="button" variant="ghost" className="min-h-11 sm:col-span-2" onClick={() => setLive(true)}>
            <ImagePlus aria-hidden="true" /> Use the camera on this screen
          </Button>
        )}
        <p className="text-center text-xs text-muted-foreground sm:col-span-2">or drop a picture here</p>
      </div>
      {(problem ?? notice) && (
        <p role="alert" className="border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {problem ?? notice}
        </p>
      )}
      <Tips />
      {live && (
        <LiveCapture
          onClose={() => setLive(false)}
          onCapture={(file) => {
            setLive(false)
            accept(file)
          }}
        />
      )}
    </div>
  )
}
