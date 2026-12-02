"use client"

import { BookOpenText, ChevronDown, ExternalLink, GripVertical, Image as ImageIcon, KeyRound, Search, Tag, TriangleAlert } from "lucide-react"
import { Reorder, useDragControls } from "motion/react"
import { useId, useState, type KeyboardEvent } from "react"
import { Chamfer } from "@/components/codex/Chamfer"
import { Badge } from "@/components/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { RadioGroupItem } from "@/components/ui/radio-group"
import { Switch } from "@/components/ui/switch"
import type { Provider } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"
import { CredentialForm } from "./credential-form"
import { CAPABILITY_LABELS, hasOptionalKey, isKeyless, providerMeta } from "./provider-meta"
import { canMakeDefault, canToggleEnabled } from "./provider-rules"

const CAPABILITY_ICONS = { metadata: BookOpenText, cover: ImageIcon, price: Tag, search_by_text: Search } as const

function Monogram({ provider }: { provider: Provider }) {
  const meta = providerMeta(provider)
  return (
    <span
      aria-hidden="true"
      className="font-display grid size-11 shrink-0 place-items-center border text-sm font-semibold tracking-wide"
      style={{
        color: `var(--${meta.tone === "brass" ? "brass-text" : meta.tone})`,
        borderColor: `color-mix(in oklab, var(--${meta.tone}) 55%, transparent)`,
        background: `color-mix(in oklab, var(--${meta.tone}) 12%, transparent)`,
      }}
    >
      {meta.monogram}
    </span>
  )
}

function StatusBadges({ provider }: { provider: Provider }) {
  const meta = providerMeta(provider)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {provider.is_default && <Badge variant="brass">Default</Badge>}
      {meta.experimental && (
        <Badge variant="oxblood">
          <TriangleAlert data-icon="inline-start" /> Experimental
        </Badge>
      )}
      {isKeyless(provider) && hasOptionalKey(provider) ? (
        <Badge variant="outline">
          <KeyRound data-icon="inline-start" /> Key recommended
        </Badge>
      ) : isKeyless(provider) ? (
        <Badge variant="forest">No key needed</Badge>
      ) : !provider.configured ? (
        <Badge variant="outline">
          <KeyRound data-icon="inline-start" /> Needs credentials
        </Badge>
      ) : (
        <Badge variant="forest">Configured</Badge>
      )}
    </div>
  )
}

function Capabilities({ provider }: { provider: Provider }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Capabilities">
      {provider.capabilities.map((c) => {
        const Icon = CAPABILITY_ICONS[c]
        return (
          <li key={c} className="inline-flex items-center gap-1.5">
            <Icon className="size-3.5 text-brass-text" aria-hidden="true" /> {CAPABILITY_LABELS[c]}
          </li>
        )
      })}
    </ul>
  )
}

interface ProviderCardProps {
  provider: Provider
  index: number
  count: number
  busy: boolean
  onToggle: (enabled: boolean) => void
  /** Keyboard / button reordering. */
  onMove: (delta: -1 | 1) => void
  onDragEnd: () => void
}

function Handle({ provider, index, count, onMove, onPointerDown }: Pick<ProviderCardProps, "provider" | "index" | "count" | "onMove"> & { onPointerDown: (e: React.PointerEvent) => void }) {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowUp") onMove(-1)
    else if (e.key === "ArrowDown") onMove(1)
    else return
    e.preventDefault()
  }
  return (
    <button
      type="button"
      aria-label={`Reorder ${provider.name}, position ${index + 1} of ${count}. Use arrow keys, or drag.`}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className="-ml-1 grid size-11 shrink-0 cursor-grab touch-none place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
    >
      <GripVertical className="size-5" aria-hidden="true" />
    </button>
  )
}

function CardHeader({ provider, switchId, busy, onToggle }: { provider: Provider; switchId: string; busy: boolean; onToggle: (enabled: boolean) => void }) {
  const gate = canToggleEnabled(provider, !provider.enabled)
  return (
    <div className="min-w-0 flex-1 sm:flex sm:items-start sm:justify-between sm:gap-3">
      <div className="min-w-0">
        <h3 className="font-display text-lg leading-tight font-medium">{provider.name}</h3>
        <div className="mt-1.5">
          <StatusBadges provider={provider} />
        </div>
      </div>
      <label htmlFor={switchId} className="mt-1 flex min-h-11 items-center gap-2 text-sm font-medium sm:mt-0">
        <span>{provider.enabled ? "Enabled" : "Disabled"}</span>
        <Switch id={switchId} aria-label={`Enable ${provider.name}`} checked={provider.enabled} disabled={busy || !gate.allowed} onCheckedChange={onToggle} />
      </label>
    </div>
  )
}

function Caveat({ text }: { text: string }) {
  return (
    <p className="mt-3 flex items-start gap-2 border-l-2 border-oxblood bg-oxblood/6 px-3 py-2 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-oxblood" aria-hidden="true" />
      <span>{text}</span>
    </p>
  )
}

/** Why a control is unavailable, in words (disabled controls cannot carry tooltips). */
function gateNotes(provider: Provider): string[] {
  if (!provider.configured) return ["Add the required credentials to enable it or make it the default."]
  const toggle = canToggleEnabled(provider, !provider.enabled)
  return !toggle.allowed && toggle.reason ? [toggle.reason] : []
}

function DefaultRadio({ provider, busy }: { provider: Provider; busy: boolean }) {
  const id = useId()
  const gate = canMakeDefault(provider)
  const disabled = busy || (!gate.allowed && !provider.is_default)
  return (
    <label htmlFor={id} className={cn("flex min-h-11 items-center gap-2 text-sm font-medium", disabled && !provider.is_default && "opacity-60")}>
      <RadioGroupItem id={id} value={provider.key} disabled={disabled} />
      Default provider
    </label>
  )
}

function CredentialsCollapsible({ provider }: { provider: Provider }) {
  const [open, setOpen] = useState(false)
  const meta = providerMeta(provider)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mt-3 border-t border-border pt-1">
      <CollapsibleTrigger className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span>{provider.config_schema.length > 0 ? "Credentials and connection" : "Connection and details"}</span>
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent className="grid grid-cols-1 gap-4 pt-2 pb-1">
        <CredentialForm provider={provider} key={credentialKey(provider)} />
        <ProviderLinks links={meta.links} />
      </CollapsibleContent>
    </Collapsible>
  )
}

function ProviderLinks({ links }: { links: { label: string; href: string }[] }) {
  if (links.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {links.map((l) => (
        <li key={l.href}>
          <a href={l.href} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-8 items-center gap-1 text-brass-text underline underline-offset-4">
            {l.label} <ExternalLink className="size-3" aria-hidden="true" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  )
}

export function ProviderCard(props: ProviderCardProps) {
  const { provider, busy, onToggle, onDragEnd } = props
  const controls = useDragControls()
  const switchId = useId()
  const meta = providerMeta(provider)
  const notes = gateNotes(provider)
  return (
    <Reorder.Item value={provider.key} dragListener={false} dragControls={controls} onDragEnd={onDragEnd} as="li" className="list-none" whileDrag={{ scale: 1.01, zIndex: 5 }}>
      <Chamfer as="article" corners={["tr"]} size={14} innerClassName="p-4 sm:p-5">
        <div className="flex items-start gap-2 sm:gap-3">
          <Handle provider={provider} index={props.index} count={props.count} onMove={props.onMove} onPointerDown={(e) => controls.start(e)} />
          <Monogram provider={provider} />
          <CardHeader provider={provider} switchId={switchId} busy={busy} onToggle={onToggle} />
        </div>
        <p className="mt-3 text-sm text-muted-foreground">{meta.blurb}</p>
        {meta.caveat && <Caveat text={meta.caveat} />}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <Capabilities provider={provider} />
          <DefaultRadio provider={provider} busy={busy} />
        </div>
        {notes.map((note) => (
          <p key={note} className="mt-1 text-xs text-muted-foreground">
            {note}
          </p>
        ))}
        <CredentialsCollapsible provider={provider} />
      </Chamfer>
    </Reorder.Item>
  )
}

/** Remount the form when what the server stores changes, so it never shows stale state. */
function credentialKey(provider: Provider): string {
  return JSON.stringify([provider.key, provider.has_secrets, provider.config])
}
