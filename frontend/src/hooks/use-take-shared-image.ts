"use client"

import { useEffect, useRef } from "react"
import { takeSharedImage } from "@/lib/shared-image"

/**
 * The receiving end of a share (`lib/shared-image.ts`): on a page opened with `?shared=` (`shared` is its value), takes
 * the waiting picture once per landing, React's development double effect included, and hands it to `onTaken` (null
 * when none waits, for instance after a reload). `onTaken` may change between renders; the latest one is called.
 */
export function useTakeSharedImage(shared: string | null, onTaken: (file: File | null, shared: string) => void) {
  const taking = useRef(false)
  const latest = useRef(onTaken)
  useEffect(() => {
    latest.current = onTaken
  })
  useEffect(() => {
    if (!shared) {
      taking.current = false
      return
    }
    if (taking.current) return
    taking.current = true
    void takeSharedImage().then((file) => latest.current(file, shared))
  }, [shared])
}
