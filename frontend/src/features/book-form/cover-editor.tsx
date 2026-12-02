"use client"

import { RotateCcw, RotateCw } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { COVER_RATIOS, NO_EDIT, applyEdit, isUnedited, nextRotation, plan, type Edit, type RatioId, type Size } from "./image-ops"

interface CoverEditorProps {
  blob: Blob | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onApply: (blob: Blob) => void
}

function Pan({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const id = useId()
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="w-20 text-sm text-muted-foreground">
        {label}
      </label>
      <input id={id} type="range" min={-1} max={1} step={0.02} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-11 flex-1 accent-brass" />
    </div>
  )
}

/** Crop to a cover ratio and rotate, with a live canvas preview. Result replaces the picked image. */
export function CoverEditor({ blob, open, onOpenChange, onApply }: CoverEditorProps) {
  const [edit, setEdit] = useState<Edit>(NO_EDIT)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [source, setSource] = useState<Size | null>(null)

  useEffect(() => {
    if (!open || !blob) return
    let cancelled = false
    void createImageBitmap(blob, { imageOrientation: "from-image" }).then((bitmap) => {
      if (!cancelled) setSource({ width: bitmap.width, height: bitmap.height })
      bitmap.close()
    })
    return () => {
      cancelled = true
    }
  }, [open, blob])

  useEffect(() => {
    if (!open || !blob) return
    let cancelled = false
    let url: string | null = null
    void applyEdit(blob, edit, 640)
      .then((b) => {
        if (cancelled) return
        url = URL.createObjectURL(b)
        setPreview(url)
      })
      .catch(() => setPreview(null))
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [open, blob, edit])

  const apply = async () => {
    if (!blob) return
    setBusy(true)
    try {
      onApply(isUnedited(edit) ? blob : await applyEdit(blob, edit))
      onOpenChange(false)
    } finally {
      setBusy(false)
    }
  }

  const slack = source ? plan(source, edit) : null
  const panNeeded = slack ? { x: slack.crop.width < slack.rotated.width - 1, y: slack.crop.height < slack.rotated.height - 1 } : { x: false, y: false }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setEdit(NO_EDIT)
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto overflow-x-hidden sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-display">Straighten and crop the cover</DialogTitle>
          <DialogDescription>Rotate the picture and cut it to a cover shape. The original file stays untouched until you save.</DialogDescription>
        </DialogHeader>
        <div className="flex justify-center bg-sunken p-3">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element -- local blob preview
            <img src={preview} alt="Cover preview" className="max-h-[42dvh] max-w-full object-contain shadow-paper" />
          ) : (
            <div className="h-48 w-32 skeleton-paper" aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Shape">
          {COVER_RATIOS.map((r) => (
            <Button key={r.id} type="button" size="sm" variant={edit.ratio === r.id ? "default" : "outline"} aria-pressed={edit.ratio === r.id} onClick={() => setEdit({ ...edit, ratio: r.id as RatioId, pan: { x: 0, y: 0 } })}>
              {r.label}
            </Button>
          ))}
          <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
          <Button type="button" size="icon-sm" variant="outline" aria-label="Rotate left" onClick={() => setEdit({ ...edit, rotation: nextRotation(edit.rotation, -1), pan: { x: 0, y: 0 } })}>
            <RotateCcw />
          </Button>
          <Button type="button" size="icon-sm" variant="outline" aria-label="Rotate right" onClick={() => setEdit({ ...edit, rotation: nextRotation(edit.rotation, 1), pan: { x: 0, y: 0 } })}>
            <RotateCw />
          </Button>
        </div>
        <div className={cn("space-y-1", !(panNeeded.x || panNeeded.y) && "hidden")}>
          {panNeeded.x && <Pan label="Move left/right" value={edit.pan.x} onChange={(x) => setEdit({ ...edit, pan: { ...edit.pan, x } })} />}
          {panNeeded.y && <Pan label="Move up/down" value={edit.pan.y} onChange={(y) => setEdit({ ...edit, pan: { ...edit.pan, y } })} />}
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={apply} disabled={busy || !blob}>
            Use this cover
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

