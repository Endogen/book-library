"use client"

import { CheckCircle2, ExternalLink, PlugZap, XCircle } from "lucide-react"
import { useMemo, useState } from "react"
import { CodeSnippet } from "@/components/codex/CodeSnippet"
import { CopyButton } from "@/components/codex/CopyButton"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { PasswordField } from "@/features/auth/password-field"
import { testConnection, type CheckResult } from "./connection-test"
import { apiBaseUrl, buildSnippets, docsUrl, llmsUrl, mcpUrl, openApiUrl, type ClientId } from "./snippets"

function ServerUrls({ origin }: { origin: string }) {
  const rows = [
    { label: "MCP server URL", value: mcpUrl(origin) },
    { label: "REST base URL", value: apiBaseUrl(origin) },
  ]
  return (
    <dl className="grid grid-cols-1 gap-3">
      {rows.map((row) => (
        <div key={row.label} className="grid grid-cols-1 gap-1">
          <dt className="eyebrow">{row.label}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto border border-border bg-muted/70 px-3 py-2 font-mono text-[0.8125rem] whitespace-nowrap dark:bg-sunken">{row.value}</code>
            <CopyButton text={row.value} label={row.label} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

function CheckLine({ check }: { check: CheckResult }) {
  const Icon = check.ok ? CheckCircle2 : XCircle
  return (
    <li className={cn("flex items-start gap-2 border-l-2 px-3 py-2 text-sm", check.ok ? "border-forest bg-forest/8" : "border-destructive bg-destructive/8")}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", check.ok ? "text-forest" : "text-destructive")} aria-hidden="true" />
      <span>
        <span className="font-medium">{check.label}: </span>
        {check.message}
      </span>
    </li>
  )
}

function ConnectionTest({ token }: { token: string }) {
  const [checks, setChecks] = useState<CheckResult[] | null>(null)
  const [pending, setPending] = useState(false)
  const run = async () => {
    setPending(true)
    setChecks(null)
    setChecks(await testConnection(token))
    setPending(false)
  }
  return (
    <div className="grid grid-cols-1 gap-3">
      <div>
        <Button type="button" variant="outline" onClick={run} disabled={pending}>
          {pending ? <Spinner /> : <PlugZap aria-hidden="true" />} Test the connection
        </Button>
      </div>
      <div role="status" aria-live="polite">
        {checks && (
          <ul className="grid grid-cols-1 gap-2" aria-label="Connection test results">
            {checks.map((c) => (
              <CheckLine key={c.id} check={c} />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/** Connect-guide: exact URLs for THIS deployment, snippets that fill in a pasted token, and a live check. */
export function ConnectGuide({ token, onTokenChange }: { token: string; onTokenChange: (value: string) => void }) {
  const origin = typeof window === "undefined" ? "" : window.location.origin
  const snippets = useMemo(() => buildSnippets({ origin, token }), [origin, token])
  const [client, setClient] = useState<ClientId>("claude-code")
  return (
    <div className="grid grid-cols-1 gap-6">
      <ServerUrls origin={origin} />
      <div className="max-w-md">
        <PasswordField label="Your API token (optional, fills the snippets)" value={token} onChange={onTokenChange} autoComplete="off" />
        <p className="mt-1.5 text-xs text-muted-foreground">Kept in this tab&apos;s memory only: never saved, never sent anywhere except by the connection test below.</p>
      </div>
      <Tabs value={client} onValueChange={(v) => setClient(v as ClientId)}>
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList aria-label="Client" className="w-max min-w-full justify-start sm:min-w-0">
            {snippets.map((s) => (
              <TabsTrigger key={s.id} value={s.id} className="flex-none px-3">
                {s.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {snippets.map((s) => (
          <TabsContent key={s.id} value={s.id} className="grid grid-cols-1 gap-2 pt-3">
            <p className="text-xs font-medium text-muted-foreground">
              <span className="eyebrow mr-2">Where</span>
              {s.target}
            </p>
            <CodeSnippet code={s.code} label={`${s.label} snippet`} wrap={s.language === "bash" && s.id === "claude-code"} />
            <p className="max-w-prose text-sm text-muted-foreground">{s.note}</p>
          </TabsContent>
        ))}
      </Tabs>
      <ConnectionTest token={token} />
      <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {[
          { href: docsUrl(origin), label: "Interactive API docs (Swagger)" },
          { href: openApiUrl(origin), label: "OpenAPI schema (JSON)" },
          { href: llmsUrl(origin), label: "llms.txt, the map for agents" },
        ].map((l) => (
          <li key={l.href}>
            <a href={l.href} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center gap-1 text-brass-text underline underline-offset-4">
              {l.label} <ExternalLink className="size-3" aria-hidden="true" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
