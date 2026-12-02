"use client"

import { KeyRound, ShieldAlert, Trash2 } from "lucide-react"
import { useId, useState, type FormEvent } from "react"
import { toast } from "sonner"
import { CopyButton } from "@/components/codex/CopyButton"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useCreateToken, useRevokeToken, useTokens } from "@/lib/api/hooks"
import type { ApiToken, CreatedToken } from "@/lib/api/schemas"
import { describeLastUsed, validateTokenName } from "./token-secret"

const date = new Intl.DateTimeFormat("en", { dateStyle: "medium" })

/** The plaintext token exists ONLY here, in component state, until the owner closes the dialog. */
function RevealDialog({ created, onClose, onUse }: { created: CreatedToken | null; onClose: () => void; onUse: (token: string) => void }) {
  const fieldId = useId()
  return (
    <Dialog open={created !== null} onOpenChange={(open) => !open && onClose()} disablePointerDismissal>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Copy your new token now</DialogTitle>
          <DialogDescription>
            <span className="flex items-start gap-2 border-l-2 border-oxblood bg-oxblood/6 px-3 py-2 text-foreground">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-oxblood" aria-hidden="true" />
              <span>
                This is the only time it is shown. Codex stores a one-way hash, so a lost token cannot be recovered, only revoked and replaced. Treat it like a password.
              </span>
            </span>
          </DialogDescription>
        </DialogHeader>
        {created && (
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor={fieldId}>
              Token <span className="font-normal text-muted-foreground">for {created.name}</span>
            </Label>
            <Input id={fieldId} readOnly value={created.token} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" spellCheck={false} autoComplete="off" />
            <div className="flex flex-wrap gap-2">
              <CopyButton text={created.token} label="token" variant="secondary" />
              <Button type="button" size="sm" variant="outline" onClick={() => onUse(created.token)}>
                Use it in the connect guide
              </Button>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            I have copied it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function CreateForm({ onCreated }: { onCreated: (token: CreatedToken) => void }) {
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const create = useCreateToken()
  const id = useId()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const check = validateTokenName(name)
    if (!check.ok) return setError(check.error)
    setError(null)
    create.mutate(check.name, {
      onSuccess: (token) => {
        setName("")
        onCreated(token)
        // The mutation cache must not keep the plaintext around once the dialog owns it.
        create.reset()
      },
      onError: (err) => toast.error(err.message),
    })
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-2" aria-label="Create an API token">
      <div className="grid min-w-52 flex-1 gap-1.5 sm:max-w-sm">
        <Label htmlFor={id}>Token name</Label>
        <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="Claude Code on my laptop" autoComplete="off" aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
      </div>
      <Button type="submit" disabled={create.isPending}>
        {create.isPending ? <Spinner /> : <KeyRound aria-hidden="true" />} Create token
      </Button>
      {error && (
        <p id={`${id}-error`} role="alert" className="basis-full text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

function TokenRow({ token, onRevoke }: { token: ApiToken; onRevoke: () => void }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border py-2.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{token.name}</p>
        <p className="text-xs text-muted-foreground">
          Created {date.format(new Date(token.created_at))} · {describeLastUsed(token.last_used_at)}
        </p>
      </div>
      <Button type="button" size="sm" variant="destructive" onClick={onRevoke} aria-label={`Revoke ${token.name}`}>
        <Trash2 aria-hidden="true" /> Revoke
      </Button>
    </li>
  )
}

function TokenList() {
  const tokens = useTokens()
  const revoke = useRevokeToken()
  const [target, setTarget] = useState<ApiToken | null>(null)
  if (tokens.isPending) return <Skeleton className="h-20 w-full" />
  if (tokens.isError) return <p role="alert" className="text-sm text-destructive">{tokens.error.message}</p>
  const confirm = () => {
    if (!target) return
    revoke.mutate(target.id, {
      onSuccess: () => toast.success(`Revoked ${target.name}. Anything using it stops working immediately.`),
      onError: (err) => toast.error(err.message),
    })
    setTarget(null)
  }
  return (
    <>
      {tokens.data.length === 0 ? (
        <p className="border border-dashed border-rule-strong px-4 py-6 text-center text-sm text-muted-foreground">No tokens yet. Create one to let an agent or script write to your library.</p>
      ) : (
        <ul className="border border-border bg-paper-raised px-4" aria-label="API tokens">
          {tokens.data.map((t) => (
            <TokenRow key={t.id} token={t} onRevoke={() => setTarget(t)} />
          ))}
        </ul>
      )}
      <AlertDialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke {target?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Anything using this token loses access immediately. This cannot be undone; create a new token if you need access again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirm}>
              Revoke token
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

export function TokensSection({ onUseToken }: { onUseToken: (token: string) => void }) {
  const [created, setCreated] = useState<CreatedToken | null>(null)
  return (
    <div className="grid grid-cols-1 gap-4">
      <CreateForm onCreated={setCreated} />
      <TokenList />
      <RevealDialog
        created={created}
        onClose={() => setCreated(null)}
        onUse={(token) => {
          onUseToken(token)
          setCreated(null)
          toast.success("Token added to the connect guide below. It stays in this tab only.")
        }}
      />
    </div>
  )
}
