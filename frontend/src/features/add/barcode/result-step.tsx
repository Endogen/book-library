"use client"

import { useQueryClient } from "@tanstack/react-query"
import { ArrowRight, BookX, CopyCheck, PenLine, RefreshCw, ScanBarcode, TriangleAlert } from "lucide-react"
import Link from "next/link"
import { useId } from "react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuthUi } from "@/features/auth"
import { isApiError } from "@/lib/api/errors"
import { qk } from "@/lib/api/keys"
import { formatIsbn13 } from "@/lib/isbn"
import { CandidatePreview } from "./candidate-preview"
import { ComparePanel } from "./compare-panel"
import type { CandidateSession } from "./use-candidate-session"
import { WishInstead } from "./wish-instead"

interface ResultStepProps {
  code: string
  session: CandidateSession
  allowDuplicate: boolean
  onAllowDuplicate: (allow: boolean) => void
  onContinue: () => void
  onManual: () => void
  onScanAgain: () => void
}

function Loading({ code }: { code: string }) {
  return (
    <div role="status" aria-live="polite" className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <span className="sr-only">Looking up {formatIsbn13(code)}</span>
      <Skeleton className="h-72 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  )
}

function LookupError({ code, error, onRetry, onManual }: { code: string; error: unknown; onRetry: () => void; onManual: () => void }) {
  const qc = useQueryClient()
  const { openLogin } = useAuthUi()
  const unauthorized = isApiError(error) && error.status === 401
  return (
    <div role="alert" className="flex flex-col items-start gap-4 border border-destructive/40 bg-destructive/5 p-5">
      <div className="flex items-start gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
        <div>
          <p className="font-display text-lg">{unauthorized ? "Your session has ended" : "The lookup did not work"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {unauthorized ? "Sign in again to look up books. Nothing you typed is lost." : isApiError(error) ? error.message : `Could not look up ${code}.`}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {unauthorized ? (
          <Button
            onClick={() => {
              void qc.invalidateQueries({ queryKey: qk.auth })
              openLogin()
            }}
          >
            Sign in
          </Button>
        ) : (
          <Button onClick={onRetry}>
            <RefreshCw aria-hidden="true" /> Try again
          </Button>
        )}
        <Button variant="outline" onClick={onManual}>
          <PenLine aria-hidden="true" /> Enter it by hand
        </Button>
      </div>
    </div>
  )
}

interface NoMatchProps {
  code: string
  session: CandidateSession
  onManual: () => void
  onScanAgain: () => void
  onRetry: () => void
}

function NoMatch({ code, session, onManual, onScanAgain, onRetry }: NoMatchProps) {
  const tried = session.compareAll
  // A provider that failed told us nothing: say so, instead of claiming the book does not exist.
  const unreached = session.failed.length > 0
  return (
    <div className="space-y-6">
      <div className="flex flex-col items-start gap-4 border border-border bg-card p-6" data-testid="no-match">
        <BookX className="size-9 text-brass-text" strokeWidth={1.25} aria-hidden="true" />
        <div>
          <p className="font-display text-xl">{unreached ? `No answer yet for ${formatIsbn13(code)}` : `No provider knows ${formatIsbn13(code)}`}</p>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            {unreached
              ? "At least one provider could not be reached or is over its quota. Try again in a moment, or catalogue it by hand: the barcode is kept for you."
              : "That happens with small presses, new releases and private editions. You can still catalogue it: the barcode is kept for you."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {unreached && (
            <Button onClick={onRetry}>
              <RefreshCw aria-hidden="true" /> Try again
            </Button>
          )}
          <Button variant={unreached ? "secondary" : "default"} onClick={onManual}>
            <PenLine aria-hidden="true" /> Continue by hand
          </Button>
          {!tried && session.configured.length > 1 && (
            <Button variant="secondary" onClick={session.requestAll} disabled={session.comparing}>
              Ask every provider
            </Button>
          )}
          <Button variant="outline" onClick={onScanAgain}>
            <ScanBarcode aria-hidden="true" /> Scan another
          </Button>
        </div>
      </div>
      <ComparePanel session={session} />
    </div>
  )
}

function DuplicateWarning({ duplicateId, allow, onAllow }: { duplicateId: string; allow: boolean; onAllow: (v: boolean) => void }) {
  const id = useId()
  return (
    <div role="alert" className="space-y-3 border border-warning/60 bg-warning/10 p-4" data-testid="duplicate-warning">
      <div className="flex items-start gap-3">
        <CopyCheck className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
        <div className="text-sm">
          <p className="font-display text-base">You already own this book</p>
          <p className="mt-0.5 text-muted-foreground">A book with this barcode is in your collection. Barcodes are unique, so a second copy is saved without one.</p>
          <Link href={`/books/${duplicateId}`} className="mt-1 inline-block text-brass-text underline underline-offset-4">
            View the existing copy
          </Link>
        </div>
      </div>
      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input id={id} type="checkbox" checked={allow} onChange={(e) => onAllow(e.target.checked)} className="size-5 accent-[var(--oxblood)]" />
        Add another copy anyway
      </label>
    </div>
  )
}

/** Result of the lookup: candidate beside the preview, provider chips, comparison, duplicate warning. */
export function ResultStep({ code, session, allowDuplicate, onAllowDuplicate, onContinue, onManual, onScanAgain }: ResultStepProps) {
  if (session.isLoading) return <Loading code={code} />
  if (session.error) return <LookupError code={code} error={session.error} onRetry={() => void session.base.refetch()} onManual={onManual} />
  if (session.entries.length === 0)
    return <NoMatch code={code} session={session} onManual={onManual} onScanAgain={onScanAgain} onRetry={() => void session.base.refetch()} />
  const blocked = !!session.duplicateId && !allowDuplicate
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="order-2 min-w-0 space-y-5 lg:order-1">
        <ComparePanel session={session} />
      </div>
      <div className="order-1 space-y-4 lg:sticky lg:top-24 lg:order-2">
        {session.duplicateId && <DuplicateWarning duplicateId={session.duplicateId} allow={allowDuplicate} onAllow={onAllowDuplicate} />}
        <CandidatePreview resolved={session.resolved} coverUrl={session.coverUrl} choice={session.choice} names={session.names} barcode={code} />
        <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
          <Button size="lg" variant="brass" className="min-h-12 flex-1" disabled={blocked} onClick={onContinue}>
            Review and save <ArrowRight aria-hidden="true" />
          </Button>
          <Button variant="outline" className="min-h-11" onClick={onManual}>
            <PenLine aria-hidden="true" /> None of this, enter by hand
          </Button>
          {!session.duplicateId && <WishInstead code={code} resolved={session.resolved} coverUrl={session.coverUrl} provider={session.defaultProvider} onDone={onScanAgain} />}
        </div>
        {blocked && <p className="text-xs text-muted-foreground">Tick &ldquo;Add another copy anyway&rdquo; to continue.</p>}
      </div>
    </div>
  )
}
