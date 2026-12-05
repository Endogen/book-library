"use client"

import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useAddQuote, useUpdateQuote } from "@/lib/api/records-hooks"
import type { Quote } from "@/lib/api/schemas"
import { DialogField, NoteInput, SaveError, orNull } from "./record-parts"

interface Draft {
  text: string
  page: string
  note: string
}

const draftOf = (q: Quote | null): Draft => ({ text: q?.text ?? "", page: q?.page ?? "", note: q?.note ?? "" })

function QuoteForm({ bookId, quote, onDone }: { bookId: string; quote: Quote | null; onDone: () => void }) {
  const add = useAddQuote(bookId)
  const update = useUpdateQuote(bookId)
  const save = quote ? update : add
  const [draft, setDraft] = useState(() => draftOf(quote))
  const [tried, setTried] = useState(false)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const missing = tried && !draft.text.trim() ? "Type or paste the passage." : null

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (!draft.text.trim()) return
    const body = { text: draft.text.trim(), page: orNull(draft.page), note: orNull(draft.note) }
    if (quote) update.mutate({ id: quote.id, patch: body }, { onSuccess: () => (onDone(), toast.success("Quote saved")) })
    else add.mutate(body, { onSuccess: () => (onDone(), toast.success("Quote added")) })
  }

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      <DialogField label="Passage" error={missing}>
        {(id, describedBy) => <Textarea id={id} rows={5} value={draft.text} maxLength={5000} aria-invalid={!!missing || undefined} aria-describedby={describedBy} onChange={(e) => set({ text: e.target.value })} className="font-display text-base leading-relaxed italic md:text-base" />}
      </DialogField>
      <DialogField label="Page" hint="“42”, “xii” or “42–43”.">
        {(id, describedBy) => <Input id={id} value={draft.page} maxLength={20} inputMode="text" autoComplete="off" aria-describedby={describedBy} onChange={(e) => set({ page: e.target.value })} className="numeric w-32" />}
      </DialogField>
      <NoteInput value={draft.note} onChange={(note) => set({ note })} rows={2} hint="Why it stayed with you. Only you see notes; the passage and page are public." />
      <SaveError error={save.error} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Spinner />} {quote ? "Save" : "Add quote"}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function QuoteDialog({ bookId, quote, open, onClose }: { bookId: string; quote: Quote | null; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{quote ? "Edit quote" : "Add a quote"}</DialogTitle>
          <DialogDescription>A passage worth keeping, with the page it is on.</DialogDescription>
        </DialogHeader>
        {open && <QuoteForm key={quote?.id ?? "new"} bookId={bookId} quote={quote} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
