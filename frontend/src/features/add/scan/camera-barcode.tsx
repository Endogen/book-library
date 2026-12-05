"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { checkBarcode } from "@/lib/isbn"
import { decodeImageFile } from "./image-decode"
import { useScannerServices } from "./scanner-services"
import { BarcodePhotoButton, ScannerView } from "./scanner-view"
import { useScanner } from "./use-scanner"

export const acceptBarcode = (raw: string): string | null => checkBarcode(raw).code

/** Why a decoded code is not a book ISBN, in the owner's words. */
export function rejectionMessage(raw: string): string {
  return /^\d{8}$/.test(raw) ? `${raw} is a short product code, not a book ISBN.` : `${raw} did not pass the ISBN check digit. Try again.`
}

interface CameraBarcodeProps {
  /** A valid EAN-13 the camera (or a photo of the barcode) read. */
  onCode: (code: string) => void
  /** The owner would rather type it. */
  onType: () => void
}

/** Live camera scanner plus "photo of the barcode", for places that need one code (the camera stops on unmount). */
export function CameraBarcode({ onCode, onType }: CameraBarcodeProps) {
  const services = useScannerServices()
  const [lastScan, setLastScan] = useState<{ code: string; key: number } | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const flash = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const found = useCallback(
    (code: string) => {
      setHint(null)
      setLastScan({ code, key: Date.now() })
      clearTimeout(flash.current)
      flash.current = setTimeout(() => setLastScan(null), 1400)
      onCode(code)
    },
    [onCode],
  )
  const rejected = useCallback((raw: string) => setHint(rejectionMessage(raw)), [])
  const scanner = useScanner({ active: true, accept: acceptBarcode, onCode: found, onRejected: rejected })
  useEffect(() => () => clearTimeout(flash.current), [])

  const onPhoto = async (file: File) => {
    setHint("Reading the picture...")
    const raw = await decodeImageFile(file, await services.createDecoder()).catch(() => null)
    if (!raw) setHint("No barcode found in that picture. Move closer, avoid glare and keep the bars sharp.")
    else if (acceptBarcode(raw)) found(acceptBarcode(raw) as string)
    else rejected(raw)
  }

  return (
    <div className="space-y-3">
      <ScannerView scanner={scanner} attachVideo={scanner.attachVideo} lastScan={lastScan} onPhoto={(f) => void onPhoto(f)} onType={onType} />
      {scanner.status !== "error" && <BarcodePhotoButton onPhoto={(f) => void onPhoto(f)} />}
      <p className="min-h-5 text-sm text-destructive" role="status" aria-live="polite">
        {hint}
      </p>
    </div>
  )
}
