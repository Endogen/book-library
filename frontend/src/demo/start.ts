import { withBase } from "@/lib/base-path"

const TAKEOVER_MS = 5000
const START_MS = 15000

/** Resolves once the worker this registration installed is running. (`serviceWorker.ready` never settles for a page outside the worker's scope.) */
async function activated(registration: ServiceWorkerRegistration): Promise<void> {
  const worker = registration.installing ?? registration.waiting ?? registration.active
  if (!worker || worker.state === "activated") return
  await new Promise<void>((resolve, reject) => {
    worker.addEventListener("statechange", () => {
      if (worker.state === "activated") resolve()
      if (worker.state === "redundant") reject(new Error("The demo's service worker could not be installed."))
    })
  })
}

/** Resolves once this page is controlled by the service worker (a first visit only gets there after the worker claims it). */
async function controlled(registration: ServiceWorkerRegistration): Promise<void> {
  if (navigator.serviceWorker.controller) return
  const taken = new Promise<void>((resolve) => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true }))
  registration.active?.postMessage("claim")
  await Promise.race([taken, timeout(TAKEOVER_MS, `The demo only runs at ${withBase("/")} (this page is outside it).`)])
}

const timeout = (ms: number, message: string) => new Promise<never>((_, reject) => setTimeout(() => reject(new Error(message)), ms))

async function bringUp(): Promise<void> {
  if (!("serviceWorker" in navigator)) throw new Error("This browser cannot run the demo (no service workers).")
  const { startMockHost } = await import("./mock-host")
  await startMockHost()
  const registration = await navigator.serviceWorker.register(withBase("/demo-sw.js"), { scope: withBase("/") })
  await activated(registration)
  await controlled(registration)
}

/**
 * Brings the demo up: the mock API in this page, then the service worker that routes `/api/v1/*` to it.
 * Children render only after this, so no request is ever sent to a host that has no API. Never hangs: it fails with a reason.
 */
export const startDemo = (): Promise<void> => Promise.race([bringUp(), timeout(START_MS, "The demo took too long to start. Reload the page.")])
