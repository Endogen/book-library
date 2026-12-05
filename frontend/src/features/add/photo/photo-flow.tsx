"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { SHARED_PARAM } from "@/lib/shared-image"
import { DoneStep } from "../done-step"
import { CAPTURE_ROUTE, photoBack, photoHref, photoProgress, parsePhotoRoute, type PhotoRoute } from "../wizard"
import { WizardShell } from "../wizard-shell"
import { CaptureStep } from "./capture-step"
import { MatchStep } from "./match-step"
import type { Match } from "./matches"
import { PhotoReview, type Photo } from "./photo-review"
import { ReadStep } from "./read-step"
import { useOcr } from "./use-ocr"
import { useSharedPhoto } from "./use-shared-photo"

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

interface StepBodyProps {
  step: PhotoRoute["step"]
  route: PhotoRoute
  photo: Photo | null
  match: Match | null
  ocr: ReturnType<typeof useOcr>
  go: (route: PhotoRoute, dir?: 1 | -1) => void
  /** Why a picture shared from another app could not be used, shown on the capture step. */
  notice: string | null
  onPhoto: (file: File) => void
  onPick: (match: Match) => void
  onManual: (fields: { title: string; author: string }) => void
}

function StepBody({ step, route, photo, match, ocr, go, notice, onPhoto, onPick, onManual }: StepBodyProps) {
  switch (step) {
    case "capture":
      return <CaptureStep onPhoto={onPhoto} notice={notice} />
    case "read":
      return photo ? (
        <ReadStep
          photoUrl={photo.url}
          ocr={ocr.state}
          initial={{ title: route.title, author: route.author }}
          onCancel={ocr.cancel}
          onRetry={() => void ocr.run(photo.file)}
          onFind={({ title, author }) => go({ step: "match", title, author, book: null })}
          onManual={onManual}
        />
      ) : null
    case "match":
      return <MatchStep title={route.title} author={route.author} onPick={onPick} onManual={() => onManual({ title: route.title, author: route.author })} onEdit={() => go({ ...route, step: "read" }, -1)} />
    case "review":
      return (
        <PhotoReview
          match={match}
          title={route.title}
          author={route.author}
          photo={photo}
          onSaved={(book) => go({ step: "done", title: "", author: "", book: book.id })}
          onCancel={() => go({ ...route, step: "match" }, -1)}
        />
      )
    case "done":
      return route.book ? <DoneStep bookId={route.book} againLabel="Photograph another" onAgain={() => go(CAPTURE_ROUTE, -1)} /> : null
  }
}

/** Steps that share one animated container: review is keyed once, done by book, the rest by name. */
const stepKeyOf = (step: PhotoRoute["step"], book: string | null): string => (step === "done" ? `done:${book}` : step)

/**
 * `/add/photo`: capture, read (OCR in a worker), match by text, review, saved. A picture shared from another app
 * (`?shared=1`, from the chooser; see `lib/shared-image.ts`) starts the flow at "read" in place of that address, so back
 * does not return to it.
 */
export function PhotoFlow() {
  const router = useRouter()
  const params = useSearchParams()
  const route = parsePhotoRoute(params)
  const { photo, replace } = usePhoto()
  const ocr = useOcr()
  const { run } = ocr
  const [match, setMatch] = useState<Match | null>(null)
  const [direction, setDirection] = useState<1 | -1>(1)
  const [shareProblem, setShareProblem] = useState<string | null>(null)

  const go = useCallback(
    (next: PhotoRoute, dir: 1 | -1 = 1, how: "push" | "replace" = "push") => {
      setDirection(dir)
      router[how](photoHref(next), { scroll: false })
    },
    [router],
  )

  // A reload loses the in-memory picture: start again from the capture step.
  const needsPhoto = route.step === "read" && !photo
  useEffect(() => {
    if (needsPhoto) router.replace(photoHref(CAPTURE_ROUTE), { scroll: false })
  }, [needsPhoto, router])

  const start = useCallback(
    (file: File, how: "push" | "replace") => {
      replace(file)
      setMatch(null)
      setShareProblem(null)
      void run(file)
      go({ ...CAPTURE_ROUTE, step: "read" }, 1, how)
    },
    [replace, run, go],
  )
  const onPhoto = useCallback((file: File) => start(file, "push"), [start])
  useSharedPhoto(params.get(SHARED_PARAM), {
    onPhoto: (file) => start(file, "replace"),
    onProblem: (message) => {
      setShareProblem(message)
      go(CAPTURE_ROUTE, 1, "replace")
    },
  })
  const onManual = (fields: { title: string; author: string }) => {
    setMatch(null)
    go({ step: "review", title: fields.title || "Untitled", author: fields.author, book: null })
  }
  const onPick = (picked: Match) => {
    setMatch(picked)
    go({ ...route, step: "review" })
  }

  const step = needsPhoto ? "capture" : route.step
  const back = photoBack(route)
  return (
    <WizardShell
      title="Add by cover photo"
      stepTitle={TITLES[step]}
      stepKey={stepKeyOf(step, route.book)}
      progress={photoProgress({ ...route, step })}
      direction={direction}
      wide={step === "match" || step === "read"}
      onBack={back && step !== "capture" ? () => go(back, -1) : null}
    >
      <StepBody step={step} route={route} photo={photo} match={match} ocr={ocr} go={go} notice={shareProblem} onPhoto={onPhoto} onPick={onPick} onManual={onManual} />
    </WizardShell>
  )
}
