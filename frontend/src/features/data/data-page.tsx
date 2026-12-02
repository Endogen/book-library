"use client"

import { PageHeader, PageShell } from "@/components/codex/PageShell"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { RequireAuth } from "@/features/auth/require-auth"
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

function DataBody() {
  const [tab, setTab] = useUrlTab(parseDataTab)
  return (
    <Tabs value={tab} onValueChange={(v) => setTab(parseDataTab(String(v)))}>
      <TabsList variant="line" aria-label="Import and export" className="mb-6 w-full justify-start overflow-x-auto sm:w-auto">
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

export function DataPage() {
  return (
    <PageShell width="prose" className="max-w-4xl">
      <PageHeader eyebrow="Owner" title="Import & export" description="Move books in and out of Codex, and keep a backup." />
      <RequireAuth title="Import and export are for the owner" description="Sign in to export, import or back up your library.">
        <DataBody />
      </RequireAuth>
    </PageShell>
  )
}
