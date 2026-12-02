"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { checkBarcode } from "@/lib/isbn"
import { DoneStep } from "../done-step"
import { decodeImageFile } from "../scan/image-decode"
import { useScannerServices } from "../scan/scanner-services"
import { useScanner } from "../scan/use-scanner"
import { useWedgeScanner } from "../scan/use-wedge"
import { SCAN_ROUTE, barcodeBack, barcodeHref, barcodeProgress, parseBarcodeRoute, type BarcodeRoute } from "../wizard"
import { WizardShell } from "../wizard-shell"
import { BatchReview } from "./batch-ui"
import { ResultStep } from "./result-step"
import { ReviewStep } from "./review-step"
import { ScanPanel, type ScanMethod } from "./scan-panel"
import { useBatch } from "./use-batch"
import { useCandidateSession, useSessionStore, type SessionStore } from "./use-candidate-session"

const TITLES: Record<BarcodeRoute["step"], string> = {
  scan: "Scan or enter the barcode",
  batch: "Review your pile",
  result: "Is this your book?",
  review: "Check the details",
  done: "Added to your library",
}

const acceptCode = (raw: string): string | null => checkBarcode(raw).code
const prefersCamera = (): boolean => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches

/** Session for one code: remounted per code so choices never leak between books. */
function CodeSteps({ route, go, onSaved, allowDuplicate, setAllowDuplicate, store }: { store: SessionStore; route: BarcodeRoute; go: (r: BarcodeRoute) => void; onSaved: (code: string, id: string) => void; allowDuplicate: boolean; setAllowDuplicate: (v: boolean) => void }) {
  const router = useRouter()
  const code = route.code as string
  const session = useCandidateSession(code, store)
  const manual = () => router.push(`/add/manual?barcode=${code}`)
  if (route.step === "result")
    return (
      <ResultStep
        code={code}
        session={session}
        allowDuplicate={allowDuplicate}
        onAllowDuplicate={setAllowDuplicate}
        onContinue={() => go({ ...route, step: "review" })}
        onManual={manual}
        onScanAgain={() => go({ ...SCAN_ROUTE, mode: route.mode })}
      />
    )
  return <ReviewStep code={code} session={session} duplicate={allowDuplicate} onSaved={(book) => onSaved(code, book.id)} onCancel={() => go({ ...route, step: "result" })} />
}

interface StepBodyProps {
  route: BarcodeRoute
  batch: ReturnType<typeof useBatch>
  store: SessionStore
  go: (r: BarcodeRoute, dir?: 1 | -1) => void
  onSaved: (code: string, id: string) => void
  allowDuplicate: boolean
  setAllowDuplicate: (v: boolean) => void
}

/** The step that is not the (always mounted) scan panel. */
function StepBody({ route, batch, store, go, onSaved, allowDuplicate, setAllowDuplicate }: StepBodyProps) {
  if (route.step === "batch")
    return (
      <BatchReview
        items={batch.items}
        dispatch={batch.dispatch}
        saving={batch.items.some((i) => i.status === "saving")}
        onSaveAll={() => void batch.saveAll()}
        onEdit={(code) => go({ step: "result", code, mode: "batch", book: null })}
        onContinueScanning={() => go({ ...SCAN_ROUTE, mode: "batch" }, -1)}
      />
    )
  if (route.step === "done" && route.book) return <DoneStep bookId={route.book} againLabel="Scan the next one" onAgain={() => go({ ...SCAN_ROUTE, mode: route.mode }, -1)} />
  if ((route.step === "result" || route.step === "review") && route.code)
    return <CodeSteps key={route.code} store={store} route={route} go={go} onSaved={onSaved} allowDuplicate={allowDuplicate} setAllowDuplicate={setAllowDuplicate} />
  return null
}

/** `/add/barcode`: camera scanner, typed ISBN, keyboard-wedge scanners, batch pile, compare and review. */
export function BarcodeFlow() {
  const router = useRouter()
  const route = parseBarcodeRoute(useSearchParams())
  const services = useScannerServices()
  const batch = useBatch()
  const store = useSessionStore()
  const [direction, setDirection] = useState<1 | -1>(1)
  const [method, setMethod] = useState<ScanMethod>(() => (prefersCamera() ? "camera" : "type"))
  const [lastScan, setLastScan] = useState<{ code: string; key: number } | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState("")
  const [allowDuplicate, setAllowDuplicate] = useState(false)
  const flash = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const go = useCallback(
    (next: BarcodeRoute, dir: 1 | -1 = 1) => {
      setDirection(dir)
      router.push(barcodeHref(next), { scroll: false })
    },
    [router],
  )

  const onScanned = useCallback(
    (code: string) => {
      setHint(null)
      setLastScan({ code, key: Date.now() })
      clearTimeout(flash.current)
      flash.current = setTimeout(() => setLastScan(null), 1400)
      if (route.mode === "batch") {
        batch.dispatch({ type: "add", code })
        setAnnouncement(`Added ${code} to the pile.`)
        return
      }
      setAnnouncement(`Scanned ${code}. Looking it up.`)
      setAllowDuplicate(false)
      go({ step: "result", code, mode: "single", book: null })
    },
    [route.mode, batch, go],
  )

  const onRejected = useCallback((raw: string) => {
    const message = /^\d{8}$/.test(raw) ? `${raw} is a short product code, not a book ISBN.` : `${raw} did not pass the ISBN check digit. Try again.`
    setHint(message)
    setAnnouncement(message)
  }, [])

  const onWedge = useCallback((raw: string) => (acceptCode(raw) ? onScanned(acceptCode(raw) as string) : onRejected(raw)), [onScanned, onRejected])
  const onPhoto = useCallback(
    async (file: File) => {
      setHint("Reading the picture...")
      const raw = await decodeImageFile(file, await services.createDecoder()).catch(() => null)
      if (!raw) setHint("No barcode found in that picture. Move closer, avoid glare and keep the bars sharp.")
      else if (acceptCode(raw)) onScanned(acceptCode(raw) as string)
      else onRejected(raw)
    },
    [services, onScanned, onRejected],
  )

  const onScan = route.step === "scan"
  const scanner = useScanner({ active: onScan && method === "camera", accept: acceptCode, onCode: onScanned, onRejected })
  useWedgeScanner(onScan, onWedge)

  useEffect(() => () => clearTimeout(flash.current), [])

  const setMode = (batchOn: boolean) => router.replace(barcodeHref({ ...route, mode: batchOn ? "batch" : "single" }), { scroll: false })
  const back = barcodeBack(route)
  const saved = useCallback(
    (code: string, id: string) => {
      batch.dispatch({ type: "remove", code })
      go({ step: "done", code: null, mode: route.mode, book: id })
    },
    [batch, go, route.mode],
  )

  return (
    <WizardShell
      title="Add by barcode"
      stepTitle={TITLES[route.step]}
      stepKey={route.step === "scan" ? "scan" : `${route.step}:${route.code ?? route.book ?? ""}`}
      progress={barcodeProgress(route)}
      direction={direction}
      wide={route.step === "result"}
      onBack={back ? () => go(back, -1) : null}
      persistent={
        <>
        <div className="sr-only" role="status" aria-live="polite" data-testid="scan-announcer">
          {announcement}
        </div>
        <ScanPanel
          hidden={!onScan}
          scanner={scanner}
          method={method}
          onMethod={setMethod}
          batch={route.mode === "batch"}
          onBatch={setMode}
          lastScan={lastScan}
          onTyped={onScanned}
          onPhoto={(f) => void onPhoto(f)}
          items={batch.items}
          dispatch={batch.dispatch}
          onReview={() => go({ ...SCAN_ROUTE, step: "batch", mode: "batch" })}
          hint={hint}
        />
        </>
      }
    >
      <StepBody route={route} batch={batch} store={store} go={go} onSaved={saved} allowDuplicate={allowDuplicate} setAllowDuplicate={setAllowDuplicate} />
    </WizardShell>
  )
}
