/*
 * Codex share target: receives a picture another app shares to the installed Codex (Android "Share" from a scanner app
 * or the gallery). The manifest (src/app/manifest.webmanifest) declares a POST of `multipart/form-data` to
 * `share-target`, an address no page lives at. This handler answers that POST inside the browser: it keeps the first
 * picture in Cache Storage and sends the browser on (303) to the chooser `add/shared?shared=1`, where the owner picks
 * what the picture is for (src/lib/shared-image.ts, same cache name and key). Anything else passes untouched.
 *
 * Imported by both service workers: the app's (public/sw.js) and the GitHub Pages demo's (demo/sw.js), which sets
 * `self.codexPagesEndInSlash` first because a static export's pages are folders (`add/shared/`). Plain JavaScript in a
 * closure, so it shares no names with the worker that imports it. Unit tested in src/lib/shared-image.test.ts.
 */
;(() => {
  /** The share URL below any base path (the GitHub Pages demo's), with or without a trailing slash. */
  const SHARE_PATH = /\/share-target\/?$/
  const CHOOSER = "/add/shared"
  const SHARED_PARAM = "shared"
  const FIELD = "image"
  const CACHE = "codex-share-target"
  const KEY = "/codex-share-target/image"
  const NAME_HEADER = "x-codex-file-name"

  self.addEventListener("fetch", (event) => {
    const url = new URL(event.request.url)
    const isShare = event.request.method === "POST" && url.origin === self.location.origin && SHARE_PATH.test(url.pathname)
    if (isShare) event.respondWith(receive(event.request, url))
  })

  const isPicture = (value) => typeof value !== "string" && value.type.startsWith("image/")

  async function firstPicture(request) {
    try {
      return (await request.formData()).getAll(FIELD).find(isPicture)
    } catch {
      return undefined
    }
  }

  /** One picture at a time: a newer share replaces one that was never picked up. */
  async function stash(file) {
    try {
      const cache = await self.caches.open(CACHE)
      const headers = { "content-type": file.type, [NAME_HEADER]: encodeURIComponent(file.name) }
      await cache.put(KEY, new Response(file, { headers }))
      return true
    } catch {
      return false
    }
  }

  async function receive(request, url) {
    const picture = await firstPicture(request)
    const kept = picture ? await stash(picture) : false
    const chooser = `${CHOOSER}${self.codexPagesEndInSlash ? "/" : ""}`
    const page = new URL(url.pathname.replace(SHARE_PATH, chooser), url)
    page.searchParams.set(SHARED_PARAM, kept ? "1" : "none")
    return Response.redirect(page.href, 303)
  }
})()
