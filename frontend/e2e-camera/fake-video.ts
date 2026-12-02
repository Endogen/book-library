import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { MOCK_CODES } from "../fixtures/lookup"
import { cameraScene, type RawFrame } from "../fixtures/barcodes"

/** The barcode the fake camera shows (a book in the mock providers). */
export const CAMERA_CODE = MOCK_CODES.everywhere

export const FAKE_VIDEO = resolve(process.cwd(), "e2e-camera", ".cache", "scene.y4m")

/** Greyscale RGBA -> planar YUV 4:2:0 (grey: chroma planes stay at 128). */
function toI420(frame: RawFrame): Buffer {
  const { width, height, data } = frame
  const out = Buffer.alloc(width * height * 1.5, 128)
  for (let i = 0; i < width * height; i++) out[i] = data[i * 4]
  return out
}

/** Writes a Y4M clip of the barcode scene; Chromium loops it as the "camera" (`--use-file-for-fake-video-capture`). */
export function ensureFakeVideo(code = CAMERA_CODE, frames = 30): string {
  if (existsSync(FAKE_VIDEO)) return FAKE_VIDEO
  const scene = cameraScene(code, { width: 640, height: 480 })
  const body = toI420(scene)
  const header = Buffer.from(`YUV4MPEG2 W${scene.width} H${scene.height} F30:1 Ip A1:1 C420jpeg\n`)
  const frame = Buffer.concat([Buffer.from("FRAME\n"), body])
  mkdirSync(dirname(FAKE_VIDEO), { recursive: true })
  writeFileSync(FAKE_VIDEO, Buffer.concat([header, ...Array.from({ length: frames }, () => frame)]))
  return FAKE_VIDEO
}
