"use client"

import { ChevronDown } from "lucide-react"
import { useId, type ReactNode } from "react"
import { PageHeader, PageShell } from "@/components/codex/PageShell"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { RequireAuth } from "@/features/auth/require-auth"
import { useMediaQuery } from "@/hooks/use-media-query"
import { useUrlTab } from "@/hooks/use-url-tab"
import { cn } from "@/lib/utils"
import { DataSection } from "@/features/data/data-section"
import { ApiPanel } from "./api/api-panel"
import { AppearancePanel } from "./appearance/appearance-panel"
import { LibraryPanel } from "./library/library-panel"
import { ProvidersPanel } from "./providers/providers-panel"
import { SecurityPanel } from "./security/security-panel"
import { TAB_INFO, parseTab, type SettingsTab, type TabInfo } from "./tabs"

const PANELS: Record<SettingsTab, () => ReactNode> = {
  providers: () => <ProvidersPanel />,
  library: () => <LibraryPanel />,
  appearance: () => <AppearancePanel />,
  data: () => <DataSection />,
  security: () => <SecurityPanel />,
  api: () => <ApiPanel />,
}

function PanelHeading({ info }: { info: TabInfo }) {
  return (
    <header className="mb-5 border-b border-border pb-3">
      <h2 className="font-display text-title leading-tight font-medium">{info.label}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{info.summary}</p>
    </header>
  )
}

/** Desktop: a left rail of tabs, the active panel beside it. */
function RailLayout({ tab, onTab }: { tab: SettingsTab; onTab: (tab: SettingsTab) => void }) {
  return (
    <Tabs value={tab} onValueChange={(v) => onTab(parseTab(String(v)))} orientation="vertical" className="md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:items-start md:gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
      <TabsList variant="line" aria-label="Settings sections" className="sticky top-[4.75rem] w-full flex-col items-stretch gap-0.5 border-r border-border p-0 pr-3">
        {TAB_INFO.map((info) => (
          <TabsTrigger
            key={info.id}
            value={info.id}
            className="h-11 flex-none justify-start gap-3 px-3 text-sm data-active:bg-accent data-active:text-foreground group-data-vertical/tabs:after:-right-[13px] group-data-vertical/tabs:after:w-[3px]"
          >
            <info.icon className="size-4 text-brass-text" aria-hidden="true" />
            {info.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {TAB_INFO.map((info) => (
        <TabsContent key={info.id} value={info.id} className="min-w-0 text-base">
          <PanelHeading info={info} />
          {PANELS[info.id]()}
        </TabsContent>
      ))}
    </Tabs>
  )
}

function Disclosure({ info, open, onToggle, children }: { info: TabInfo; open: boolean; onToggle: () => void; children: ReactNode }) {
  const id = useId()
  return (
    <section className="border-b border-border first:border-t">
      <h2>
        <button
          type="button"
          id={`${id}-trigger`}
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={onToggle}
          className="flex min-h-14 w-full items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <info.icon className="size-5 text-brass-text" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="font-display block text-lg leading-tight">{info.label}</span>
            <span className="block truncate text-xs text-muted-foreground">{info.summary}</span>
          </span>
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
      </h2>
      {open && (
        <div id={`${id}-panel`} role="region" aria-labelledby={`${id}-trigger`} className="pt-2 pb-6">
          {children}
        </div>
      )}
    </section>
  )
}

/** Phones: stacked disclosures, one open at a time (the open one is the `?tab=`). */
function StackLayout({ tab, onTab }: { tab: SettingsTab; onTab: (tab: SettingsTab) => void }) {
  return (
    <div>
      {TAB_INFO.map((info) => (
        <Disclosure key={info.id} info={info} open={info.id === tab} onToggle={() => onTab(info.id)}>
          {PANELS[info.id]()}
        </Disclosure>
      ))}
    </div>
  )
}

function SettingsBody() {
  const [tab, setTab] = useUrlTab(parseTab)
  const mobile = useMediaQuery("(max-width: 767px)")
  return mobile ? <StackLayout tab={tab} onTab={setTab} /> : <RailLayout tab={tab} onTab={setTab} />
}

export function SettingsPage() {
  return (
    <PageShell width="default">
      <PageHeader eyebrow="Owner" title="Settings" description="Providers, library defaults, appearance, import and export, your password and API access." />
      <RequireAuth title="Settings are for the owner" description="Sign in to change providers, tokens and defaults.">
        <SettingsBody />
      </RequireAuth>
    </PageShell>
  )
}
