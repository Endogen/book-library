"use client"

import { useEffect } from "react"

/**
 * Stands in for the root layout when the layout itself fails, so it brings its own document and cannot lean on the
 * app's stylesheet or fonts. Colours follow the OS scheme; the technical message stays in the console.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          fontFamily: "Georgia, 'Times New Roman', serif",
          background: "light-dark(#f4ecdc, #16130f)",
          color: "light-dark(#1b1612, #f4ecdc)",
          colorScheme: "light dark",
        }}
      >
        <main role="alert" style={{ maxWidth: "32rem", padding: "2rem" }}>
          <h1 style={{ fontSize: "1.75rem", margin: "0 0 0.75rem" }}>The whole library came loose</h1>
          <p style={{ margin: "0 0 1.5rem", lineHeight: 1.5 }}>
            Something broke before the page could be set. Trying again usually puts it right.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{ font: "inherit", padding: "0.5rem 1.25rem", cursor: "pointer", background: "transparent", color: "inherit", border: "1px solid currentColor" }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  )
}
