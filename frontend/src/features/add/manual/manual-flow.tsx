"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useMemo, useState } from "react"
import { DoneStep } from "../done-step"
import { EMPTY_VALUES } from "@/features/book-form/model"
import { NO_COVER } from "@/features/book-form/cover"
import { checkBarcode } from "@/lib/isbn"
import { AddBookForm } from "../add-book-form"
import { WizardShell } from "../wizard-shell"
import { barcodeHref, type BarcodeRoute } from "../wizard"

/** `/add/manual`: the whole form, autosaved as a draft; `?barcode=` pre-fills (from a lookup that found nothing). */
export function ManualFlow() {
  const router = useRouter()
  const params = useSearchParams()
  const [direction] = useState<1 | -1>(1)
  const barcode = checkBarcode(params.get("barcode") ?? "").code ?? ""
  const book = params.get("book")
  const initial = useMemo(() => ({ ...EMPTY_VALUES, barcode }), [barcode])
  const isDone = params.get("step") === "done" && !!book
  return (
    <WizardShell
      title="Add by hand"
      stepTitle={isDone ? "Added to your library" : "Describe the book"}
      stepKey={isDone ? "done" : "form"}
      progress={{ steps: ["Describe", "Saved"], index: isDone ? 1 : 0 }}
      direction={direction}
      wide
      onBack={isDone ? null : () => router.push("/add")}
      backLabel="All ways to add"
    >
      {isDone && book ? (
        <DoneStep bookId={book} againLabel="Add another by hand" onAgain={() => router.push("/add/manual")} />
      ) : (
        <AddBookForm
          initialValues={initial}
          initialCover={NO_COVER}
          draftKey="manual"
          onSaved={(saved) => router.push(`/add/manual?step=done&book=${saved.id}`)}
          onCancel={() => router.push("/add")}
          onLookupBarcode={(code) => router.push(barcodeHref({ step: "result", code, mode: "single", book: null } satisfies BarcodeRoute))}
        />
      )}
    </WizardShell>
  )
}
