"use client"

import { Camera, Keyboard, Layers } from "lucide-react"
import { useId } from "react"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { BarcodePhotoButton, ScannerView } from "../scan/scanner-view"
import { IsbnInput } from "../scan/isbn-input"
import type { ScannerState } from "../scan/use-scanner"
import type { BatchAction, BatchItem } from "./batch-store"
import { BatchTray } from "./batch-ui"

export type ScanMethod = "camera" | "type"

interface ScanPanelProps {
  hidden: boolean
  scanner: ScannerState
  method: ScanMethod
  onMethod: (m: ScanMethod) => void
  batch: boolean
  onBatch: (on: boolean) => void
  lastScan: { code: string; key: number } | null
  onTyped: (code: string) => void
  onPhoto: (file: File) => void
  items: BatchItem[]
  dispatch: (a: BatchAction) => void
  onReview: () => void
  hint: string | null
}

function MethodTabs({ method, onMethod }: { method: ScanMethod; onMethod: (m: ScanMethod) => void }) {
  const options = [
    { id: "camera" as const, label: "Camera", icon: Camera },
    { id: "type" as const, label: "Type or paste", icon: Keyboard },
  ]
  return (
    <div role="tablist" aria-label="How to enter the barcode" className="grid grid-cols-2 border border-border bg-muted p-0.5">
      {options.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`scan-tab-${id}`}
          aria-selected={method === id}
          aria-controls="scan-method-panel"
          onClick={() => onMethod(id)}
          className={cn("flex min-h-11 items-center justify-center gap-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", method === id ? "bg-card shadow-paper" : "text-muted-foreground hover:text-foreground")}
        >
          <Icon className="size-4" aria-hidden="true" /> {label}
        </button>
      ))}
    </div>
  )
}

/** The scan step's whole body. Rendered once and only hidden between steps so the camera stays warm. */
export function ScanPanel({ hidden, scanner, method, onMethod, batch, onBatch, lastScan, onTyped, onPhoto, items, dispatch, onReview, hint }: ScanPanelProps) {
  const batchId = useId()
  return (
    <div hidden={hidden} className="space-y-4" data-testid="scan-panel">
      <MethodTabs method={method} onMethod={onMethod} />
      <div id="scan-method-panel" role="tabpanel" aria-labelledby={`scan-tab-${method}`} className="space-y-4">
        {/* The scanner (and its <video>) stays mounted; only visibility changes. */}
        <div hidden={method !== "camera"} className="space-y-3">
          <ScannerView scanner={scanner} lastScan={lastScan} onPhoto={onPhoto} onType={() => onMethod("type")} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <BarcodePhotoButton onPhoto={onPhoto} />
          </div>
        </div>
        {method === "type" && (
          <div className="space-y-4 border border-border bg-card p-4 sm:p-5">
            <IsbnInput onSubmit={onTyped} autoFocus />
            <p className="text-xs text-muted-foreground">A USB or Bluetooth barcode scanner works here too: just scan, no need to click anywhere.</p>
            <BarcodePhotoButton onPhoto={onPhoto} variant="secondary" />
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-4 border border-border bg-paper-raised px-3 py-2.5">
        <div className="flex items-center gap-3">
          <Layers className="size-5 text-brass-text" aria-hidden="true" />
          <div>
            <label htmlFor={batchId} className="text-sm font-medium">
              Batch mode
            </label>
            <p className="text-xs text-muted-foreground">Keep scanning a pile; save everything at the end.</p>
          </div>
        </div>
        <Switch id={batchId} checked={batch} onCheckedChange={onBatch} />
      </div>
      <p className="min-h-5 text-sm text-destructive" role="status" aria-live="polite">
        {hint}
      </p>
      {batch && <BatchTray items={items} dispatch={dispatch} onReview={onReview} />}
    </div>
  )
}
