"use client"

import { useEffect } from "react"
import { withBase } from "@/lib/base-path"
import { SHARE_TARGET_PATH } from "@/lib/shared-image"

/**
 * Registers the share target's service worker (`public/sw.js`) from every page: an installed Codex can be sent a picture
 * before its photo page was ever opened. Scoped to the share URL alone, where no page lives: no page is ever controlled
 * by it, so it never stands between a page and its requests. The demo registers its own worker for the whole site (`src/demo/start.ts`), which carries the share target too,
 * so nothing is registered there. Without a worker (no support, a private window) a share reaches the server instead and
 * opens the empty photo page; there is nothing more to tell the owner, so a failed registration stays silent.
 */
export function ShareTargetWorker() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_DEMO === "1" || !("serviceWorker" in navigator)) return
    navigator.serviceWorker.register(withBase("/sw.js"), { scope: withBase(SHARE_TARGET_PATH), updateViaCache: "none" }).catch(() => undefined)
  }, [])
  return null
}
