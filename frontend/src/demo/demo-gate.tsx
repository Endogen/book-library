"use client"

import { useEffect, useState, type ReactNode } from "react"
import { BrandMark } from "@/components/shell/brand"
import { DemoBanner } from "./demo-banner"
import { startDemo } from "./start"

type State = { phase: "starting" } | { phase: "ready" } | { phase: "failed"; message: string }

function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="status" className="grid min-h-dvh place-items-center px-6 text-center">
      <div className="max-w-sm">
        <BrandMark className="mx-auto mb-4 size-10" />
        <p className="font-display text-xl font-medium">{title}</p>
        {children && <p className="mt-2 text-sm text-muted-foreground">{children}</p>}
      </div>
    </div>
  )
}

/** Holds the whole app back until the in-browser API is up. Only the demo build contains it (see providers.tsx). */
export function DemoGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ phase: "starting" })
  useEffect(() => {
    startDemo().then(
      () => setState({ phase: "ready" }),
      (error: unknown) => setState({ phase: "failed", message: error instanceof Error ? error.message : "The demo could not start." }),
    )
  }, [])

  if (state.phase === "starting") return <Notice title="Opening the library…" />
  if (state.phase === "failed") return <Notice title="The demo could not start">{state.message}</Notice>
  return (
    <>
      <DemoBanner />
      {children}
    </>
  )
}
