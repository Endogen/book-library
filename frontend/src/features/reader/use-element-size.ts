"use client"

import { useCallback, useEffect, useRef, useState } from "react"

export interface Size {
  width: number
  height: number
}

/** Content-box size of an element, kept current by a ResizeObserver. Returns 0x0 until measured. */
export function useElementSize<T extends HTMLElement>(): [(node: T | null) => void, Size] {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const observer = useRef<ResizeObserver | null>(null)
  const ref = useCallback((node: T | null) => {
    observer.current?.disconnect()
    observer.current = null
    if (!node) return
    const read = () => {
      const { width, height } = node.getBoundingClientRect()
      setSize((prev) => (Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5 ? prev : { width: Math.floor(width), height: Math.floor(height) }))
    }
    read()
    observer.current = new ResizeObserver(read)
    observer.current.observe(node)
  }, [])
  useEffect(() => () => observer.current?.disconnect(), [])
  return [ref, size]
}
