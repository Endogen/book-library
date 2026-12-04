"use client"

import { ChevronDown } from "lucide-react"
import { useId, type ReactNode } from "react"
import { PageHeader, PageShell } from "@/components/codex/PageShell"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { RequireAuth } from "@/features/auth"
import { useUrlTab } from "@/hooks/use-url-tab"
import { cn } from "@/lib/utils"
import { DataSection } from "@/features/data"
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
    <header className="mb-5 hidden border-b border-border pb-3 md:block">
      <h2 className="font-display text-title leading-tight font-medium">{info.label}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{info.summary}</p>
    </header>
  )
}

/** Phones only: the section's disclosure button (the open section is the `?tab=`). */
function DisclosureButton({ info, open, panelId, onToggle }: { info: TabInfo; open: boolean; panelId: string; onToggle: () => void }) {
  return (
    <h2 className="md:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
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
  )
}

function Section({ info, open, panels, onTab }: { info: TabInfo; open: boolean; panels: SettingsPanels; onTab: (tab: SettingsTab) => void }) {
  const panelId = `${useId()}-panel`
  return (
    <section className="max-md:border-b max-md:border-border max-md:first:border-t">
      <DisclosureButton info={info} open={open} panelId={panelId} onToggle={() => onTab(info.id)} />
      <TabsContent value={info.id} id={panelId} className="min-w-0 text-base max-md:pt-2 max-md:pb-6">
        <PanelHeading info={info} />
        {panels[info.id]()}
      </TabsContent>
    </section>
  )
}

export type SettingsPanels = Record<SettingsTab, () => ReactNode>

/**
 * One tree for every width: a left rail of tabs from `md` up, stacked disclosures on phones, switched by CSS only.
 * Swapping two layouts on a media query would remount the open panel when a phone rotates across the breakpoint,
 * losing the one-time API token reveal, a running import or export, and half-filled forms.
 */
export function SettingsLayout({ tab, onTab, panels = PANELS }: { tab: SettingsTab; onTab: (tab: SettingsTab) => void; panels?: SettingsPanels }) {
  return (
    <Tabs
      value={tab}
      onValueChange={(v) => onTab(parseTab(String(v)))}
      orientation="vertical"
      className="flex-col gap-0 md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:items-start md:gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12"
    >
      <TabsList variant="line" aria-label="Settings sections" className="sticky top-[4.75rem] hidden w-full flex-col items-stretch gap-0.5 border-r border-border p-0 pr-3 md:flex">
        {TAB_INFO.map((info) => (
          <TabsTrigger
            key={info.id}
            value={info.id}
            className="h-11 flex-none justify-start gap-3 px-3 text-sm data-active:bg-accent data-active:text-foreground data-[orientation=vertical]:after:-right-[13px] data-[orientation=vertical]:after:w-[3px]"
          >
            <info.icon className="size-4 text-brass-text" aria-hidden="true" />
            {info.label}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="min-w-0">
        {TAB_INFO.map((info) => (
          <Section key={info.id} info={info} open={info.id === tab} panels={panels} onTab={onTab} />
        ))}
      </div>
    </Tabs>
  )
}

function SettingsBody() {
  const [tab, setTab] = useUrlTab(parseTab)
  return <SettingsLayout tab={tab} onTab={setTab} />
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
