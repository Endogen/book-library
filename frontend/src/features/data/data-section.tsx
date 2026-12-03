"use client"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useUrlTab } from "@/hooks/use-url-tab"
import { BackupPanel } from "./backup/backup-panel"
import { DATA_TAB_INFO, parseDataTab, type DataTab } from "./data-tabs"
import { ExportPanel } from "./export/export-panel"
import { ImportSection } from "./import/import-section"

const PANELS: Record<DataTab, () => React.ReactNode> = {
  export: () => <ExportPanel />,
  import: () => <ImportSection />,
  backup: () => <BackupPanel />,
}

/** Import, export and backup: a section of Settings (`/settings?tab=data&section=export`). */
export function DataSection() {
  const [tab, setTab] = useUrlTab(parseDataTab, "section")
  return (
    <Tabs value={tab} onValueChange={(v) => setTab(parseDataTab(String(v)))}>
      <TabsList variant="line" aria-label="Import and export" className="mb-6 w-full justify-start sm:w-auto">
        {DATA_TAB_INFO.map((info) => (
          <TabsTrigger key={info.id} value={info.id} className="h-11 flex-none gap-2 px-4">
            <info.icon className="size-4 text-brass-text" aria-hidden="true" />
            {info.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {DATA_TAB_INFO.map((info) => (
        <TabsContent key={info.id} value={info.id} className="min-w-0">
          <p className="mb-5 max-w-prose text-sm text-muted-foreground">{info.summary}</p>
          {PANELS[info.id]()}
        </TabsContent>
      ))}
    </Tabs>
  )
}
