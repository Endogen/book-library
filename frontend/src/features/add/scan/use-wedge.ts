"use client"

import { useEffect, useRef } from "react"
import { createWedgeDetector } from "./wedge"

/** Listens for USB/Bluetooth scanner bursts (digits + Enter) anywhere on the page while `enabled`. */
export function useWedgeScanner(enabled: boolean, onScan: (code: string) => void): void {
  const handler = useRef(onScan)
  useEffect(() => {
    handler.current = onScan
  })
  useEffect(() => {
    if (!enabled) return
    const detector = createWedgeDetector({ onScan: (code) => handler.current(code) })
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (detector.handle({ key: event.key, at: event.timeStamp })) event.preventDefault()
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [enabled])
}
