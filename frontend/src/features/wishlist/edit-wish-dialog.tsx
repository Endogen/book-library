"use client"

import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { isApiError } from "@/lib/api/errors"
import type { WishItem } from "@/lib/api/schemas"
import { useUpdateWish } from "@/lib/api/wishlist-hooks"
import { IdentityFields, identityFields, identityOf, identityProblems } from "./identity-fields"
import { termsFields, termsOf } from "./model"
import { WishTermsFields } from "./wish-fields"

function EditForm({ item, siteCurrency, onDone }: { item: WishItem; siteCurrency: string; onDone: () => void }) {
  const update = useUpdateWish()
  const [identity, setIdentity] = useState(() => identityOf(item))
  const [terms, setTerms] = useState(() => termsOf(item, siteCurrency))
  const [tried, setTried] = useState(false)
  const problems = identityProblems(identity)
  const fields = termsFields(terms)
  const blocked = Object.keys(problems).length > 0 || fields === null

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (blocked) return
    update.mutate({ id: item.id, patch: { ...identityFields(identity), ...fields } }, { onSuccess: () => (onDone(), toast.success("Saved")) })
  }

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      <IdentityFields identity={identity} onChange={setIdentity} problems={tried ? problems : {}} />
      <WishTermsFields terms={terms} onChange={setTerms} targetError={fields === null ? "Type a price like 12.50, or leave it empty." : null} />
      {update.error && (
        <p role="alert" className="text-sm text-destructive">
          {isApiError(update.error) ? update.error.message : "That did not save. Try again."}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={update.isPending}>
          {update.isPending && <Spinner />} Save
        </Button>
      </DialogFooter>
    </form>
  )
}

export function EditWishDialog({ item, siteCurrency, onClose }: { item: WishItem | null; siteCurrency: string; onClose: () => void }) {
  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit wish</DialogTitle>
          <DialogDescription>{item ? `“${item.title}”` : null}</DialogDescription>
        </DialogHeader>
        {item && <EditForm key={item.id} item={item} siteCurrency={siteCurrency} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
