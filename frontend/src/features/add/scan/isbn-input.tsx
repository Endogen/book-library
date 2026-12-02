"use client"

import { Check, CircleAlert, Search } from "lucide-react"
import { useId, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { checkBarcode, formatIsbn13 } from "@/lib/isbn"
import { cn } from "@/lib/utils"

interface IsbnInputProps {
  onSubmit: (code: string) => void
  submitLabel?: string
  autoFocus?: boolean
  className?: string
  initial?: string
  pending?: boolean
}

type Check = ReturnType<typeof checkBarcode>

function kindLabel(check: Check): string {
  if (check.isbn10 && check.cleaned.length === 10) return "ISBN-10 "
  return check.isBookland ? "ISBN-13 " : "Barcode "
}

function Verdict({ check }: { check: Check & { code: string } }) {
  return (
    <>
      <Check className="size-4" aria-hidden="true" />
      <span>
        {kindLabel(check)}
        <span className="font-mono">{check.isBookland ? formatIsbn13(check.code) : check.code}</span>
        {!check.isBookland && " (not a book ISBN, but we can try)"}
      </span>
    </>
  )
}

function statusBody(check: Check, showProblem: boolean) {
  if (check.valid && check.code) return <Verdict check={{ ...check, code: check.code }} />
  if (!showProblem) return "Paste it, or type it with or without hyphens."
  return (
    <>
      <CircleAlert className="size-4" aria-hidden="true" />
      {check.message}
    </>
  )
}

/** Live verdict under the field: valid (what it is), a problem (why not), or the gentle hint. */
function Status({ id, check, showProblem }: { id: string; check: Check; showProblem: boolean }) {
  const tone = check.valid ? "text-success" : showProblem ? "text-destructive" : "text-muted-foreground"
  return (
    <p id={id} role="status" className={cn("flex min-h-5 items-center gap-1.5 text-sm", tone)}>
      {statusBody(check, showProblem)}
    </p>
  )
}

/** Typed or pasted ISBN with live checksum feedback. Hyphens, spaces and ISBN-10 are fine. */
export function IsbnInput({ onSubmit, submitLabel = "Look it up", autoFocus, className, initial = "", pending }: IsbnInputProps) {
  const id = useId()
  const [value, setValue] = useState(initial)
  const [touched, setTouched] = useState(false)
  const check = checkBarcode(value)
  const showProblem = value.trim() !== "" && !check.valid && (touched || check.issue === "checksum" || check.issue === "chars")

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setTouched(true)
    if (check.code) onSubmit(check.code)
  }

  return (
    <form onSubmit={submit} className={cn("space-y-2", className)} noValidate>
      <label htmlFor={id} className="eyebrow block">
        ISBN or barcode number
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => setTouched(true)}
          inputMode="numeric"
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus={autoFocus}
          placeholder="978-0-14-044913-6"
          aria-invalid={showProblem || undefined}
          aria-describedby={`${id}-status`}
          className="h-12 font-mono text-lg tracking-wider touch:h-12"
        />
        <Button type="submit" size="lg" disabled={!check.valid || pending} className="h-12 shrink-0">
          <Search aria-hidden="true" /> {submitLabel}
        </Button>
      </div>
      <Status id={`${id}-status`} check={check} showProblem={showProblem} />
    </form>
  )
}
