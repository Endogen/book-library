"use client"

import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react"
import { createTesseractEngine, type OcrEngine } from "./ocr"

const OcrContext = createContext<OcrEngine | null>(null)

/** Provide a different engine (component tests use a scripted one). Without it a real engine is made per mount. */
export function OcrProvider({ engine, children }: { engine: OcrEngine; children: ReactNode }) {
  return <OcrContext.Provider value={engine}>{children}</OcrContext.Provider>
}

/** The OCR engine for this page; a real tesseract.js one is created lazily and disposed on unmount. */
export function useOcrEngine(): OcrEngine {
  const injected = useContext(OcrContext)
  const own = useMemo(() => (injected ? null : createTesseractEngine()), [injected])
  useEffect(() => () => own?.dispose(), [own])
  return injected ?? (own as OcrEngine)
}
