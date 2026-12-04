import { Suspense as ReactSuspense, type ReactNode } from "react"
import { HydrationMark } from "./hydration-mark"

/**
 * React's `Suspense` with a hydration mark in its content and its fallback, so `<html data-hydrated>` waits for this
 * boundary too (see hydration-mark.tsx). Use it instead of React's: ESLint refuses `Suspense` from "react" elsewhere.
 * The mark is a hidden first child, so it takes no space and leaves `:last-child` (and `space-*`) alone.
 */
export function Suspense({ children, fallback }: { children: ReactNode; fallback?: ReactNode }) {
  return (
    <ReactSuspense
      fallback={
        <>
          <HydrationMark />
          {fallback}
        </>
      }
    >
      <HydrationMark />
      {children}
    </ReactSuspense>
  )
}
