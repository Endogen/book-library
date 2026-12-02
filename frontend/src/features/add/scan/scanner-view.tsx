"use client"

import { Camera, CameraOff, Flashlight, FlashlightOff, ImagePlus, Keyboard, Volume2, VolumeX } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useId, useState, type ChangeEvent } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { beepEnabled, setBeepEnabled } from "./feedback"
import type { ScannerState } from "./use-scanner"

interface ScannerViewProps {
  scanner: Omit<ScannerState, "attachVideo">
  /** Callback ref of the preview <video>, kept apart from `scanner` so reading its state is not mistaken for ref access. */
  attachVideo: (element: HTMLVideoElement | null) => void
  /** Shown over the viewfinder for a moment after each successful scan. */
  lastScan: { code: string; key: number } | null
  /** Photo-of-the-barcode fallback (native camera app or file picker). */
  onPhoto: (file: File) => void
  onType: () => void
  className?: string
}

function Corner({ className }: { className: string }) {
  return <span aria-hidden="true" className={cn("absolute size-6 border-brass", className)} />
}

function Viewfinder({ locked }: { locked: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
      <div
        className={cn(
          "relative h-[36%] w-[80%] max-w-xl shadow-[0_0_0_100vmax_rgb(0_0_0/0.52)] transition-colors duration-200",
          locked && "bg-success/25",
        )}
      >
        <Corner className="top-0 left-0 border-t-[3px] border-l-[3px]" />
        <Corner className="top-0 right-0 border-t-[3px] border-r-[3px]" />
        <Corner className="bottom-0 left-0 border-b-[3px] border-l-[3px]" />
        <Corner className="right-0 bottom-0 border-r-[3px] border-b-[3px]" />
        <motion.span
          className="absolute inset-x-2 h-0.5 bg-[linear-gradient(90deg,transparent,#e8cf86,transparent)] shadow-[0_0_10px_2px_rgb(232_207_134/0.55)]"
          initial={{ top: "6%" }}
          animate={{ top: ["6%", "94%"] }}
          transition={{ duration: 1.8, ease: "easeInOut", repeat: Infinity, repeatType: "reverse" }}
        />
      </div>
    </div>
  )
}

function FocusRing({ point }: { point: NonNullable<ScannerState["focusPoint"]> }) {
  return (
    <motion.span
      key={point.key}
      aria-hidden="true"
      className="pointer-events-none absolute size-16 -translate-x-1/2 -translate-y-1/2 border-2 border-brass"
      style={{ left: `${point.x}%`, top: `${point.y}%` }}
      initial={{ scale: 1.5, opacity: 0.9 }}
      animate={{ scale: 1, opacity: 0 }}
      transition={{ duration: 0.8 }}
    />
  )
}

function Controls({ scanner }: { scanner: Pick<ScannerState, "torch"> }) {
  const [beep, setBeep] = useState(() => beepEnabled())
  const { torch } = scanner
  return (
    <div className="absolute top-3 right-3 flex gap-2">
      {torch.supported && (
        <Button type="button" variant="secondary" size="icon" aria-pressed={torch.on} aria-label={torch.on ? "Turn the torch off" : "Turn the torch on"} onClick={torch.toggle} className="bg-black/55 text-white hover:bg-black/70">
          {torch.on ? <Flashlight className="size-5 text-brass" /> : <FlashlightOff className="size-5" />}
        </Button>
      )}
      <Button
        type="button"
        variant="secondary"
        size="icon"
        aria-pressed={beep}
        aria-label={beep ? "Mute the scan beep" : "Play a beep on scan"}
        onClick={() => {
          setBeepEnabled(!beep)
          setBeep(!beep)
        }}
        className="bg-black/55 text-white hover:bg-black/70"
      >
        {beep ? <Volume2 className="size-5 text-brass" /> : <VolumeX className="size-5" />}
      </Button>
    </div>
  )
}

/** Photo-of-the-barcode picker: opens the native camera on phones, a file chooser elsewhere. */
export function BarcodePhotoButton({ onPhoto, variant = "outline" }: { onPhoto: (file: File) => void; variant?: "outline" | "secondary" }) {
  const id = useId()
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (file) onPhoto(file)
  }
  return (
    <>
      <input id={id} type="file" accept="image/*" capture="environment" className="sr-only" onChange={onChange} data-testid="barcode-photo-input" />
      <Button type="button" variant={variant} nativeButton={false} render={<label htmlFor={id} />} className="cursor-pointer">
        <ImagePlus aria-hidden="true" /> Photo of the barcode
      </Button>
    </>
  )
}

function Problem({ scanner, onPhoto, onType }: Pick<ScannerViewProps, "scanner" | "onPhoto" | "onType">) {
  const { error } = scanner
  const insecure = error?.kind === "insecure"
  return (
    <div role="alert" className="flex size-full flex-col items-center justify-center gap-4 bg-sunken p-6 text-center">
      <CameraOff className="size-10 text-brass-text" strokeWidth={1.25} aria-hidden="true" />
      <div className="max-w-sm">
        <p className="font-display text-lg">{insecure ? "The camera needs a secure page" : "The camera is not available"}</p>
        <p className="mt-1 text-sm text-muted-foreground">{error?.message}</p>
        {insecure && (
          <p className="mt-2 text-xs text-muted-foreground">
            Use <span className="font-mono">https://</span> or <span className="font-mono">localhost</span>. Until then the photo and typing options work everywhere.
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {!insecure && error?.kind !== "unsupported" && (
          <Button type="button" onClick={scanner.retry}>
            <Camera aria-hidden="true" /> Try again
          </Button>
        )}
        <BarcodePhotoButton onPhoto={onPhoto} />
        <Button type="button" variant="outline" onClick={onType}>
          <Keyboard aria-hidden="true" /> Type the ISBN
        </Button>
      </div>
    </div>
  )
}

/** Live camera preview with viewfinder, animated scan line, torch, tap-to-focus and graceful failure. */
export function ScannerView({ scanner, attachVideo, lastScan, onPhoto, onType, className }: ScannerViewProps) {
  const failed = scanner.status === "error"
  return (
    <section
      aria-label="Barcode scanner"
      className={cn("relative isolate overflow-hidden border border-rule-strong bg-ink text-white", className)}
      data-testid="scanner"
      data-status={scanner.status}
    >
      <div className="relative aspect-[4/5] max-h-[66dvh] min-h-64 w-full sm:aspect-[16/10]" onPointerDown={scanner.onPreviewPointerDown}>
        {/* Always mounted so the stream can attach; hidden while there is nothing to show. */}
        <video ref={attachVideo} playsInline muted autoPlay aria-hidden="true" className={cn("absolute inset-0 size-full object-cover", scanner.status !== "live" && "invisible")} />
        {failed && <div className="absolute inset-0 text-foreground"><Problem scanner={scanner} onPhoto={onPhoto} onType={onType} /></div>}
        {scanner.status === "starting" && (
          <div className="absolute inset-0 flex items-center justify-center bg-ink/80 text-sm text-white/80" role="status">
            Starting the camera...
          </div>
        )}
        {scanner.status === "live" && (
          <>
            <Viewfinder locked={!!lastScan} />
            <Controls scanner={scanner} />
            {scanner.focusPoint && <FocusRing point={scanner.focusPoint} />}
            <p className="absolute inset-x-0 bottom-3 px-4 text-center text-xs tracking-wide text-white/80 [text-shadow:0_1px_2px_rgb(0_0_0/0.8)]">
              Hold the barcode inside the frame. Tap the picture to focus.
            </p>
          </>
        )}
        <AnimatePresence>
          {lastScan && (
            <motion.div
              key={lastScan.key}
              className="pointer-events-none absolute inset-x-6 top-4 flex items-center justify-center"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <span className="chamfer chamfer-tr bg-success px-3 py-1.5 font-mono text-sm text-white [--chamfer:8px]">{lastScan.code}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  )
}
