"use client"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useUrlTab } from "@/hooks/use-url-tab"
import type { ImportKind } from "./file-check"
import { ImportPanel } from "./import-panel"

const KINDS: { id: ImportKind; label: string }[] = [
  { id: "codex", label: "Codex archive" },
  { id: "csv", label: "CSV or Goodreads" },
]

const parseKind = (raw: string | null): ImportKind => (raw === "csv" ? "csv" : "codex")

/** Both importers share one wizard; `?kind=csv` selects the CSV one. */
export function ImportSection() {
  const [kind, setKind] = useUrlTab(parseKind, "kind")
  return (
    <Tabs value={kind} onValueChange={(v) => setKind(parseKind(String(v)))}>
      <TabsList aria-label="What to import" className="mb-5">
        {KINDS.map((k) => (
          <TabsTrigger key={k.id} value={k.id} className="px-4">
            {k.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {KINDS.map((k) => (
        <TabsContent key={k.id} value={k.id}>
          {/* Keyed so switching kind starts a clean wizard. */}
          <ImportPanel key={k.id} kind={k.id} />
        </TabsContent>
      ))}
    </Tabs>
  )
}
