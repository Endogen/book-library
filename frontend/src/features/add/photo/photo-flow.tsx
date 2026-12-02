"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { DoneStep } from "../done-step"
import { CAPTURE_ROUTE, photoBack, photoHref, photoProgress, parsePhotoRoute, type PhotoRoute } from "../wizard"
import { WizardShell } from "../wizard-shell"
import { CaptureStep } from "./capture-step"
import { MatchStep } from "./match-step"
import type { Match } from "./matches"
import { PhotoReview, type Photo } from "./photo-review"
import { ReadStep } from "./read-step"
import { useOcr } from "./use-ocr"

const TITLES: Record<PhotoRoute["step"], string> = {
  capture: "Photograph the cover",
  read: "Check what we read",
  match: "Is this your book?",
  review: "Check the details",
  done: "Added to your library",
}

/** Holds the picture in memory (it cannot live in the URL) and revokes its object URL when replaced or left. */
function usePhoto() {
  const [photo, setPhoto] = useState<Photo | null>(null)
  const latest = useRef<Photo | null>(null)
  const replace = useCallback((file: File | null) => {
    if (latest.current) URL.revokeObjectURL(latest.current.url)
    latest.current = file ? { file, url: URL.createObjectURL(file) } : null
    setPhoto(latest.current)
  }, [])
  useEffect(
    () => () => {
      if (latest.current) URL.revokeObjectURL(latest.current.url)
    },
    [],
  )
  return { photo, replace }
}

/** `/add/photo`: capture, read (OCR in a worker), match by text, review, saved. */
export function PhotoFlow() {
  const router = useRouter()
  const route = parsePhotoRoute(useSearchParams())
  const { photo, replace } = usePhoto()
  const ocr = useOcr()
  const [match, setMatch] = useState<Match | null>(null)
  const [direction, setDirection] = useState<1 | -1>(1)

  const go = useCallback(
    (next: PhotoRoute, dir: 1 | -1 = 1) => {
      setDirection(dir)
      router.push(photoHref(next), { scroll: false })
    },
    [router],
  )

  // A reload loses the in-memory picture: start again from the capture step.
  const needsPhoto = route.step === "read" && !photo
  useEffect(() => {
    if (needsPhoto) router.replace(photoHref(CAPTURE_ROUTE), { scroll: false })
  }, [needsPhoto, router])

  const onPhoto = useCallback(
    (file: File) => {
      replace(file)
      setMatch(null)
      void ocr.run(file)
      go({ ...CAPTURE_ROUTE, step: "read" })
    },
    [replace, ocr, go],
  )

  const step = needsPhoto ? "capture" : route.step
  const back = photoBack(route)
  const manual = (fields: { title: string; author: string }) => {
    setMatch(null)
    go({ step: "review", title: fields.title || "Untitled", author: fields.author, book: null })
  }

  return (
    <WizardShell
      title="Add by cover photo"
      stepTitle={TITLES[step]}
      stepKey={step === "done" ? `done:${route.book}` : step === "review" ? "review" : step}
      progress={photoProgress({ ...route, step })}
      direction={direction}
      wide={step === "match" || step === "read"}
      onBack={step === "capture" ? null : back ? () => go(back, -1) : null}
    >
      {step === "capture" && <CaptureStep onPhoto={onPhoto} />}
      {step === "read" && photo && (
        <ReadStep
          photoUrl={photo.url}
          ocr={ocr.state}
          initial={{ title: route.title, author: route.author }}
          onCancel={ocr.cancel}
          onRetry={() => void ocr.run(photo.file)}
          onFind={({ title, author }) => go({ step: "match", title, author, book: null })}
          onManual={manual}
        />
      )}
      {step === "match" && (
        <MatchStep
          title={route.title}
          author={route.author}
          onPick={(picked) => {
            setMatch(picked)
            go({ ...route, step: "review" })
          }}
          onManual={() => manual({ title: route.title, author: route.author })}
          onEdit={() => go({ ...route, step: "read" }, -1)}
        />
      )}
      {step === "review" && (
        <PhotoReview
          match={match}
          title={route.title}
          author={route.author}
          photo={photo}
          onSaved={(book) => go({ step: "done", title: "", author: "", book: book.id })}
          onCancel={() => go({ ...route, step: "match" }, -1)}
        />
      )}
      {step === "done" && route.book && <DoneStep bookId={route.book} againLabel="Photograph another" onAgain={() => go(CAPTURE_ROUTE, -1)} />}
    </WizardShell>
  )
}
