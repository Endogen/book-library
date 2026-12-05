"use client"

import { RotateCcw, RotateCw, Scan } from "lucide-react"
import { useEffect, useId, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { CornerPicker } from "./corner-picker"
import { COVER_RATIOS, NO_EDIT, applyEdit, isUnedited, nextRotation, plan, type Edit, type RatioId, type Size } from "./image-ops"
import { DEFAULT_QUAD, isConvex, type Quad } from "./perspective"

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
      <input
        id={id}
        type="range"
        min={-1}
        max={1}
        step={0.02}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 flex-1 accent-brass"
      />
    </div>
  )
}

/** An object URL for `blob` while `active`, revoked when it changes. */
function useObjectUrl(blob: Blob | null, active: boolean): string | null {
  const url = useMemo(() => (active && blob ? URL.createObjectURL(blob) : null), [blob, active])
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])
  return url
}

/** Size of the photo, upright. */
function useSourceSize(blob: Blob | null, open: boolean): Size | null {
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
  return source
}

/** A small rendering of the edit, refreshed whenever it changes. */
function usePreview(blob: Blob | null, edit: Edit, active: boolean): string | null {
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => {
    if (!active || !blob) return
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
      if (!url) return
      URL.revokeObjectURL(url)
      // never leave a released URL on screen (it would fail to load when the preview comes back)
      const released = url
      setPreview((shown) => (shown === released ? null : shown))
    }
  }, [active, blob, edit])
  return preview
}

interface ToolsProps {
  edit: Edit
  onEdit: (edit: Edit) => void
  onStraighten: () => void
}

function Tools({ edit, onEdit, onStraighten }: ToolsProps) {
  const turn = (dir: 1 | -1) =>
    onEdit({
      ...edit,
      rotation: nextRotation(edit.rotation, dir),
      pan: { x: 0, y: 0 },
    })
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button type="button" size="sm" variant={edit.corners ? "default" : "outline"} aria-pressed={edit.corners !== null} onClick={onStraighten}>
          <Scan aria-hidden="true" /> Straighten corners
        </Button>
        <span className="text-xs text-muted-foreground">
          {edit.corners ? "Flattened from the four corners you placed." : "For a cover photographed at an angle."}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Shape">
        {COVER_RATIOS.map((r) => (
          <Button
            key={r.id}
            type="button"
            size="sm"
            variant={edit.ratio === r.id ? "default" : "outline"}
            aria-pressed={edit.ratio === r.id}
            onClick={() => onEdit({ ...edit, ratio: r.id as RatioId, pan: { x: 0, y: 0 } })}
          >
            {r.label}
          </Button>
        ))}
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
        <Button type="button" size="icon-sm" variant="outline" aria-label="Rotate left" onClick={() => turn(-1)}>
          <RotateCcw />
        </Button>
        <Button type="button" size="icon-sm" variant="outline" aria-label="Rotate right" onClick={() => turn(1)}>
          <RotateCw />
        </Button>
      </div>
    </div>
  )
}

function Preview({ src }: { src: string | null }) {
  return (
    <div className="flex justify-center bg-sunken p-3">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- local blob preview
        <img src={src} alt="Cover preview" className="max-h-[42dvh] max-w-full object-contain shadow-paper" />
      ) : (
        <div className="h-48 w-32 skeleton-paper" aria-hidden="true" />
      )}
    </div>
  )
}

function PanControls({ source, edit, onEdit }: { source: Size | null; edit: Edit; onEdit: (edit: Edit) => void }) {
  const slack = source ? plan(source, edit) : null
  const x = slack ? slack.crop.width < slack.rotated.width - 1 : false
  const y = slack ? slack.crop.height < slack.rotated.height - 1 : false
  return (
    <div className={cn("space-y-1", !(x || y) && "hidden")}>
      {x && <Pan label="Move left/right" value={edit.pan.x} onChange={(v) => onEdit({ ...edit, pan: { ...edit.pan, x: v } })} />}
      {y && <Pan label="Move up/down" value={edit.pan.y} onChange={(v) => onEdit({ ...edit, pan: { ...edit.pan, y: v } })} />}
    </div>
  )
}

interface CornerStepProps {
  photo: string | null
  draft: Quad
  onDraft: (quad: Quad) => void
  onDone: (quad: Quad | null) => void
  onBack: () => void
}

/** Step 1 (optional): put the handles on the cover's corners; the part inside becomes a flat rectangle. */
function CornerStep({ photo, draft, onDraft, onDone, onBack }: CornerStepProps) {
  return (
    <>
      {photo ? <CornerPicker src={photo} quad={draft} onChange={onDraft} /> : <div className="h-48 skeleton-paper" aria-hidden="true" />}
      <DialogFooter className="gap-2">
        <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => onDone(null)}>
          No straightening
        </Button>
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button type="button" onClick={() => onDone(draft)} disabled={!isConvex(draft)}>
          Straighten
        </Button>
      </DialogFooter>
    </>
  )
}

/** Straighten (four corners), crop to a cover ratio and rotate, with a live canvas preview. Result replaces the picked image. */
export function CoverEditor({ blob, open, onOpenChange, onApply }: CoverEditorProps) {
  const [edit, setEdit] = useState<Edit>(NO_EDIT)
  const [busy, setBusy] = useState(false)
  // non-null while the owner places the corners (the draft they are moving)
  const [draft, setDraft] = useState<Quad | null>(null)
  const source = useSourceSize(blob, open)
  const preview = usePreview(blob, edit, open && draft === null)
  const photo = useObjectUrl(blob, open && draft !== null)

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
  const finishCorners = (corners: Quad | null) => {
    setEdit({ ...edit, corners, pan: { x: 0, y: 0 } })
    setDraft(null)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setEdit(NO_EDIT)
        setDraft(null)
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto overflow-x-hidden sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-display">{draft ? "Find the cover's corners" : "Straighten and crop the cover"}</DialogTitle>
          <DialogDescription>
            {draft
              ? "Photographed at an angle? Put a handle on each corner of the cover and it is flattened into a clean rectangle."
              : "Straighten, rotate and cut the picture to a cover shape. The original file stays untouched until you save."}
          </DialogDescription>
        </DialogHeader>
        {draft ? (
          <CornerStep photo={photo} draft={draft} onDraft={setDraft} onDone={finishCorners} onBack={() => setDraft(null)} />
        ) : (
          <>
            <Preview src={preview} />
            <Tools edit={edit} onEdit={setEdit} onStraighten={() => setDraft(edit.corners ?? DEFAULT_QUAD)} />
            <PanControls source={source} edit={edit} onEdit={setEdit} />
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={apply} disabled={busy || !blob}>
                Use this cover
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
