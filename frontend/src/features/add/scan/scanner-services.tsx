"use client"

import { createContext, useContext, type ReactNode } from "react"
import { liveCamera } from "./camera"
import type { BarcodeDecoder, CameraSource } from "./types"
import { createZxingDecoder } from "./zxing-decoder"

export interface ScannerServices {
  camera: CameraSource
  createDecoder: () => Promise<BarcodeDecoder>
}

const defaults: ScannerServices = { camera: liveCamera, createDecoder: createZxingDecoder }

const ScannerServicesContext = createContext<ScannerServices>(defaults)

/** Swap the camera or decoder (component tests feed fixture frames; production uses the defaults). */
export function ScannerServicesProvider({ value, children }: { value: Partial<ScannerServices>; children: ReactNode }) {
  return <ScannerServicesContext.Provider value={{ ...defaults, ...value }}>{children}</ScannerServicesContext.Provider>
}

export function useScannerServices(): ScannerServices {
  return useContext(ScannerServicesContext)
}
