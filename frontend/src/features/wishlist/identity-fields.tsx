"use client"

import { useId } from "react"
import { Input } from "@/components/ui/input"
import { checkBarcode } from "@/lib/isbn"
import { parseAuthors } from "./model"

export interface Identity {
  title: string
  authors: string
  isbn: string
}

export const identityOf = (item: { title: string; authors: string[]; barcode: string | null } | null): Identity => ({ title: item?.title ?? "", authors: item?.authors.join(", ") ?? "", isbn: item?.barcode ?? "" })

/** Problems that stop a save, keyed by field (empty when the identity is fine). */
export function identityProblems(identity: Identity): Partial<Record<keyof Identity, string>> {
  const problems: Partial<Record<keyof Identity, string>> = {}
  if (!identity.title.trim()) problems.title = "A title is needed."
  if (identity.isbn.trim() && !checkBarcode(identity.isbn).valid) problems.isbn = checkBarcode(identity.isbn).message ?? "Not a valid ISBN."
  return problems
}

/** Identity as API fields (the server derives the ISBN-10 and normalises the code). */
export const identityFields = (identity: Identity) => ({ title: identity.title.trim(), authors: parseAuthors(identity.authors), barcode: identity.isbn.trim() ? checkBarcode(identity.isbn).code : null })

function Field({ label, value, onChange, error, placeholder, mono, required }: { label: string; value: string; onChange: (v: string) => void; error?: string; placeholder?: string; mono?: boolean; required?: boolean }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="eyebrow block">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      <Input id={id} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} required={required} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-error` : undefined} className={mono ? "font-mono" : undefined} autoComplete="off" />
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

/** Title, authors and the optional ISBN: what identifies the wished book. */
export function IdentityFields({ identity, onChange, problems }: { identity: Identity; onChange: (i: Identity) => void; problems: Partial<Record<keyof Identity, string>> }) {
  const set = (key: keyof Identity, value: string) => onChange({ ...identity, [key]: value })
  return (
    <div className="grid gap-4">
      <Field label="Title" required value={identity.title} onChange={(v) => set("title", v)} error={problems.title} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Author" value={identity.authors} onChange={(v) => set("authors", v)} placeholder="Several: separate with commas" />
        <Field label="ISBN (optional)" value={identity.isbn} onChange={(v) => set("isbn", v)} error={problems.isbn} placeholder="978…" mono />
      </div>
    </div>
  )
}
