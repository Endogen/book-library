import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { ScannerServicesProvider, type ScannerServices } from "./scanner-services"
import type { BarcodeDecoder, FrameSource } from "./types"
import { useScanner } from "./use-scanner"

function setup(services: Partial<ScannerServices>) {
  const wrapper = ({ children }: { children: ReactNode }) => <ScannerServicesProvider value={services}>{children}</ScannerServicesProvider>
  const hook = renderHook(() => useScanner({ active: true, accept: (raw) => raw, onCode: vi.fn() }), { wrapper })
  act(() => hook.result.current.attachVideo(document.createElement("video")))
  return hook
}

const sourceWith = (stop: () => void): FrameSource => ({ grab: () => null, stop })
const decoder: BarcodeDecoder = { decode: () => null }

describe("useScanner camera lifecycle", () => {
  it("releases the camera when the decoder cannot be created (the stream must not stay on)", async () => {
    const stop = vi.fn()
    const { result } = setup({ camera: { open: async () => sourceWith(stop) }, createDecoder: () => Promise.reject(new Error("chunk failed to load")) })
    await waitFor(() => expect(result.current.status).toBe("error"))
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it("goes live with both ready and releases the camera on unmount", async () => {
    const stop = vi.fn()
    const { result, unmount } = setup({ camera: { open: async () => sourceWith(stop) }, createDecoder: async () => decoder })
    await waitFor(() => expect(result.current.status).toBe("live"))
    expect(stop).not.toHaveBeenCalled()
    unmount()
    expect(stop).toHaveBeenCalled()
  })
})
