"use client"

import { useCallback, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { FindByIsbn, FindBySearch, type ManualSeed } from "./find-steps"
import { IdentityFields, identityFields, identityProblems, type Identity } from "./identity-fields"
import type { AddTab } from "./use-wishlist-url"
import { WishDetailsStep, type WishDraft } from "./wish-details-step"

const TAB_LABELS: Record<AddTab, string> = { isbn: "ISBN or barcode", search: "Search by title", manual: "By hand" }

function ByHand({ seed, onNext }: { seed: ManualSeed; onNext: (draft: WishDraft) => void }) {
  const [identity, setIdentity] = useState<Identity>({ title: seed.title ?? "", authors: seed.authors ?? "", isbn: seed.isbn ?? "" })
  const [tried, setTried] = useState(false)
  const problems = identityProblems(identity)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (Object.keys(problems).length === 0) onNext({ input: identityFields(identity), source: null })
  }
  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      <IdentityFields identity={identity} onChange={setIdentity} problems={tried ? problems : {}} />
      <DialogFooter>
        <Button type="submit">Continue</Button>
      </DialogFooter>
    </form>
  )
}

/** Find the book (three ways), then set priority, price and note. The tab lives in the URL (`?add=`). */
function AddFlow({ tab, onTab, siteCurrency, onDone }: { tab: AddTab; onTab: (t: AddTab) => void; siteCurrency: string; onDone: () => void }) {
  const [draft, setDraft] = useState<WishDraft | null>(null)
  const [seed, setSeed] = useState<ManualSeed>({})
  const toManual = useCallback(
    (next: ManualSeed) => {
      setSeed(next)
      onTab("manual")
    },
    [onTab],
  )
  if (draft) return <WishDetailsStep draft={draft} siteCurrency={siteCurrency} onBack={() => setDraft(null)} onDone={onDone} />
  return (
    <Tabs value={tab} onValueChange={(value) => onTab(value as AddTab)} className="gap-5">
      <TabsList variant="line" className="w-full justify-start gap-4 border-b border-border px-0">
        {(Object.keys(TAB_LABELS) as AddTab[]).map((t) => (
          <TabsTrigger key={t} value={t} className="flex-none px-0">
            {TAB_LABELS[t]}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="isbn">{tab === "isbn" && <FindByIsbn onFound={setDraft} onManual={toManual} />}</TabsContent>
      <TabsContent value="search">{tab === "search" && <FindBySearch onFound={setDraft} onManual={toManual} />}</TabsContent>
      <TabsContent value="manual">{tab === "manual" && <ByHand key={JSON.stringify(seed)} seed={seed} onNext={setDraft} />}</TabsContent>
    </Tabs>
  )
}

export function AddWishDialog({ tab, onTab, onClose, siteCurrency }: { tab: AddTab | null; onTab: (t: AddTab) => void; onClose: () => void; siteCurrency: string }) {
  return (
    <Dialog open={tab !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-5 overflow-y-auto sm:max-w-xl" data-testid="add-wish-dialog">
        <DialogHeader>
          <DialogTitle>Add a wanted book</DialogTitle>
          <DialogDescription>Scan or type its ISBN, search by title, or write it down. Nothing is bought.</DialogDescription>
        </DialogHeader>
        {tab && <AddFlow tab={tab} onTab={onTab} siteCurrency={siteCurrency} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
