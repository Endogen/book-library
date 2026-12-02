/** An RGBA frame, as `ImageData` and the fixture renderer produce it. */
export interface Frame {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** Turns one frame into a barcode string (digits) or null when nothing readable is in view. */
export interface BarcodeDecoder {
  decode(frame: Frame): string | null
}

export interface TorchControl {
  /** Whether the active track exposes a torch. */
  supported: boolean
  set(on: boolean): Promise<void>
}

/** Anything that can hand the scanner frames: a live camera, a fixture, an uploaded image. */
export interface FrameSource {
  /** Latest frame, or null when the source has none yet (video still warming up). */
  grab(): Frame | null
  stop(): void
  /** Present for live cameras only. */
  torch?: TorchControl
  /** Full-resolution still (JPEG) for "take a photo"; sources without it are read through `grab()`. */
  still?(): Promise<Blob | null>
}

export interface OpenOptions {
  /** `photo` asks for the camera's best resolution (cover photos); `scan` keeps frames small and fast. */
  quality?: "scan" | "photo"
}

/**
 * Opens a FrameSource. The real implementation calls getUserMedia and plays the stream in `video` (the visible
 * preview); tests inject sources that ignore the element and replay fixture frames.
 */
export interface CameraSource {
  open(video: HTMLVideoElement | null, options?: OpenOptions): Promise<FrameSource>
}

export type CameraErrorKind = "insecure" | "unsupported" | "denied" | "no-camera" | "busy" | "unknown"

export class CameraError extends Error {
  readonly kind: CameraErrorKind
  constructor(kind: CameraErrorKind, message: string) {
    super(message)
    this.name = "CameraError"
    this.kind = kind
  }
}
