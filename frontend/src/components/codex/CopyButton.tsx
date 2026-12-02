"use client"

import { Check, Copy } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { copyText } from "@/lib/clipboard"

interface CopyButtonProps {
  text: string
  /** Accessible name noun: "Copy <label>". */
  label: string
  size?: "sm" | "default" | "xs"
  variant?: "outline" | "ghost" | "secondary"
  className?: string
}

/** Copies on click and says so (button label + a polite live region). */
export function CopyButton({ text, label, size = "sm", variant = "outline", className }: CopyButtonProps) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  const onClick = async () => {
    setState((await copyText(text)) ? "copied" : "failed")
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setState("idle"), 2000)
  }
  return (
    <>
      <Button type="button" size={size} variant={variant} className={className} onClick={onClick} aria-label={`Copy ${label}`}>
        {state === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {state === "copied" ? "Copied" : state === "failed" ? "Press Ctrl+C" : "Copy"}
      </Button>
      <span className="sr-only" role="status" aria-live="polite">
        {state === "copied" ? `${label} copied to the clipboard.` : state === "failed" ? `Could not copy ${label}. Select it and copy manually.` : ""}
      </span>
    </>
  )
}
