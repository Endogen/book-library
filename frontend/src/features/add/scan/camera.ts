import { CameraError, type CameraSource, type Frame, type FrameSource, type TorchControl } from "./types"

/** Longest side of a grabbed frame. Phones deliver 1280x720; more pixels only slow the decoder down. */
const MAX_SIDE = 1280

interface TorchCapabilities extends MediaTrackCapabilities {
  torch?: boolean
  focusMode?: string[]
}

type TorchConstraint = MediaTrackConstraintSet & { torch?: boolean; focusMode?: string; pointsOfInterest?: { x: number; y: number }[] }

const CAMERA_FAILURES: Record<string, [CameraError["kind"], string]> = {
  NotAllowedError: ["denied", "Camera access was blocked. Allow the camera for this site in your browser settings, then try again."],
  NotFoundError: ["no-camera", "No camera was found on this device."],
  NotReadableError: ["busy", "The camera is in use by another app. Close it and try again."],
  SecurityError: ["insecure", ""],
}
const CAMERA_ALIASES: Record<string, string> = {
  PermissionDeniedError: "NotAllowedError",
  DevicesNotFoundError: "NotFoundError",
  OverconstrainedError: "NotFoundError",
  TrackStartError: "NotReadableError",
  AbortError: "NotReadableError",
}

/** Maps a getUserMedia failure to the message the owner sees. */
export function classifyCameraError(error: unknown): CameraError {
  const raw = error instanceof Error ? error.name : ""
  const [kind, message] = CAMERA_FAILURES[CAMERA_ALIASES[raw] ?? raw] ?? ["unknown", "The camera could not be started."]
  return new CameraError(kind, kind === "insecure" ? insecureMessage() : message)
}

export function insecureMessage(): string {
  return "Browsers only allow camera access on HTTPS pages or on localhost. Open this site over HTTPS, or use the photo and typing options below."
}

/** Throws a CameraError when getUserMedia cannot work at all in this page. */
export function assertCameraAvailable(): void {
  if (typeof window === "undefined") throw new CameraError("unsupported", "The camera is not available here.")
  if (!window.isSecureContext) throw new CameraError("insecure", insecureMessage())
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError("unsupported", "This browser cannot access the camera. Try the photo or typing options below.")
}

function torchOf(track: MediaStreamTrack): TorchControl {
  const caps = (track.getCapabilities?.() ?? {}) as TorchCapabilities
  return {
    supported: !!caps.torch,
    async set(on) {
      await track.applyConstraints({ advanced: [{ torch: on } as TorchConstraint] })
    },
  }
}

/** Continuous autofocus where the browser allows it; ignored elsewhere. */
async function preferContinuousFocus(track: MediaStreamTrack): Promise<void> {
  const caps = (track.getCapabilities?.() ?? {}) as TorchCapabilities
  if (!caps.focusMode?.includes("continuous")) return
  try {
    await track.applyConstraints({ advanced: [{ focusMode: "continuous" } as TorchConstraint] })
  } catch {
    // Not fatal: the camera keeps its default focus mode.
  }
}

/** Best-effort tap to focus (Chromium on Android honours single-shot with a point of interest). */
export async function focusAt(track: MediaStreamTrack | undefined, x: number, y: number): Promise<boolean> {
  const caps = (track?.getCapabilities?.() ?? {}) as TorchCapabilities
  if (!track || !caps.focusMode?.includes("single-shot")) return false
  try {
    await track.applyConstraints({ advanced: [{ focusMode: "single-shot", pointsOfInterest: [{ x, y }] } as TorchConstraint] })
    return true
  } catch {
    return false
  }
}

function frameGrabber(video: HTMLVideoElement): () => Frame | null {
  const canvas = document.createElement("canvas")
  const context = canvas.getContext("2d", { willReadFrequently: true })
  return () => {
    if (!context || video.readyState < 2 || video.videoWidth === 0) return null
    const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const image = context.getImageData(0, 0, canvas.width, canvas.height)
    return { data: image.data, width: image.width, height: image.height }
  }
}

/** Full-resolution JPEG of the current video frame. */
function stillOf(video: HTMLVideoElement): Promise<Blob | null> {
  if (video.readyState < 2 || video.videoWidth === 0) return Promise.resolve(null)
  const canvas = document.createElement("canvas")
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  canvas.getContext("2d")?.drawImage(video, 0, 0)
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92))
}

export interface LiveFrameSource extends FrameSource {
  track: MediaStreamTrack | undefined
}

/** The real camera: rear-facing preferred, played in the visible <video>, frames read from it. */
export const liveCamera: CameraSource = {
  async open(video, options) {
    assertCameraAvailable()
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, ...(options?.quality === "photo" ? { width: { ideal: 2560 }, height: { ideal: 1440 } } : { width: { ideal: 1280 }, height: { ideal: 720 } }) },
      })
    } catch (error) {
      throw classifyCameraError(error)
    }
    const owned = video ?? document.createElement("video")
    owned.muted = true
    owned.playsInline = true
    owned.srcObject = stream
    try {
      await owned.play()
    } catch {
      stream.getTracks().forEach((t) => t.stop())
      throw new CameraError("busy", "The camera preview could not start.")
    }
    const track = stream.getVideoTracks()[0]
    await preferContinuousFocus(track)
    const source: LiveFrameSource = {
      track,
      grab: frameGrabber(owned),
      still: () => stillOf(owned),
      torch: torchOf(track),
      stop() {
        stream.getTracks().forEach((t) => t.stop())
        owned.srcObject = null
      },
    }
    return source
  },
}
