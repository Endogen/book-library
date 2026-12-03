"use client"

import { withBase } from "@/lib/base-path"
import { DEMO_PASSWORD } from "./config"
import { createReplayLog } from "./replay-log"

/** Drops what this tab changed and opens the untouched library. */
function startOver() {
  createReplayLog(sessionStorage).clear()
  window.location.assign(withBase("/"))
}

/** Says what this site is. It sits above the app and scrolls away with the page. */
export function DemoBanner() {
  return (
    <aside aria-label="About this demo" className="border-b border-border bg-muted/60 px-4 py-1.5 text-center text-xs text-muted-foreground">
      <strong className="font-semibold text-foreground">Live demo.</strong> Everything runs in your browser and stays in this tab. Visitors see no prices paid, notes or digital copies; to see those and to edit, sign in as the owner with the password{" "}
      <code className="bg-background px-1 font-mono text-foreground">{DEMO_PASSWORD}</code>.{" "}
      <button type="button" onClick={startOver} className="font-medium text-brass-text underline underline-offset-4">
        Start over
      </button>
    </aside>
  )
}
