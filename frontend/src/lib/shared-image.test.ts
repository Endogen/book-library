// @vitest-environment node
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { SHARED_CHOICE_PATH, SHARED_IMAGE_FIELD, SHARED_PARAM, SHARE_TARGET_PATH, peekSharedImage, takeSharedImage } from "./shared-image"

/**
 * The hand-off of a picture shared to Codex from another app: the service worker (`public/share-target.js`, plain
 * JavaScript, run here against a stand-in `self`) answers the share POST and stashes the file; the chooser looks at it
 * and the page chosen takes it. Node's own Request/FormData/File/Response stand in for the browser's, an in-memory map
 * for Cache Storage. (vitest runs in `frontend/`.)
 */

const ORIGIN = "https://codex.test"
const WORKER_SOURCE = readFileSync(join(process.cwd(), "public/share-target.js"), "utf8")
const MANIFEST = JSON.parse(readFileSync(join(process.cwd(), "src/app/manifest.webmanifest"), "utf8")) as {
  share_target: { action: string; params: { files: { name: string }[] } }
}

type Store = Map<string, Response>

function memoryCaches(): CacheStorage {
  const stores = new Map<string, Store>()
  const keyOf = (key: RequestInfo | URL) => new URL(key instanceof Request ? key.url : String(key), ORIGIN).href
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>()
    stores.set(name, store)
    return {
      put: async (key: RequestInfo | URL, res: Response) => void store.set(keyOf(key), res),
      match: async (key: RequestInfo | URL) => store.get(keyOf(key))?.clone(),
      delete: async (key: RequestInfo | URL) => store.delete(keyOf(key)),
    }
  }
  return { open } as unknown as CacheStorage
}

interface FetchEventLike {
  request: Request
  respondWith: (answer: Promise<Response> | Response) => void
}

/**
 * Runs the worker script once and returns its fetch handler as "what would the worker answer (undefined: it lets it
 * pass)". `pagesEndInSlash` is what the demo's worker sets before importing the script.
 */
function startWorker(caches: CacheStorage, { pagesEndInSlash = false } = {}) {
  const listeners: Record<string, (event: FetchEventLike) => void> = {}
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    caches,
    codexPagesEndInSlash: pagesEndInSlash,
    addEventListener: (type: string, fn: (event: FetchEventLike) => void) => (listeners[type] = fn),
  }
  new Function("self", WORKER_SOURCE)(self)
  return async (request: Request): Promise<Response | undefined> => {
    let answer: Promise<Response> | undefined
    listeners.fetch({ request, respondWith: (res) => (answer = Promise.resolve(res)) })
    return answer
  }
}

const jpeg = (name = "cover.jpg") => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])], name, { type: "image/jpeg" })

function share(files: File[], path = SHARE_TARGET_PATH): Request {
  const form = new FormData()
  form.set("title", "Scan")
  for (const file of files) form.append(SHARED_IMAGE_FIELD, file)
  return new Request(`${ORIGIN}${path}`, { method: "POST", body: form })
}

describe("share target hand-off (service worker -> chooser -> the page chosen)", () => {
  it("the manifest sends shares where this worker answers, in the field it reads", () => {
    expect(new URL(MANIFEST.share_target.action, `${ORIGIN}/manifest.webmanifest`).pathname).toBe(SHARE_TARGET_PATH)
    expect(MANIFEST.share_target.params.files.map((f) => f.name)).toEqual([SHARED_IMAGE_FIELD])
  })

  it("stashes a shared JPEG and sends the browser to the chooser, which looks without taking; the page chosen takes it once", async () => {
    const caches = memoryCaches()
    const res = await startWorker(caches)(share([jpeg()]))

    expect(res?.status).toBe(303)
    expect(res?.headers.get("location")).toBe(`${ORIGIN}${SHARED_CHOICE_PATH}?${SHARED_PARAM}=1`)
    expect((await peekSharedImage(caches))?.name).toBe("cover.jpg")
    expect((await peekSharedImage(caches))?.name).toBe("cover.jpg")

    const file = await takeSharedImage(caches)
    expect(file?.name).toBe("cover.jpg")
    expect(file?.type).toBe("image/jpeg")
    expect(new Uint8Array(await file!.arrayBuffer())).toEqual(new Uint8Array(await jpeg().arrayBuffer()))
    expect(await takeSharedImage(caches)).toBeNull()
    expect(await peekSharedImage(caches)).toBeNull()
  })

  it("stays below the base path, and lands on the folder-style address in the static export (the GitHub Pages demo)", async () => {
    const server = await startWorker(memoryCaches())(share([jpeg()], `/book-library${SHARE_TARGET_PATH}`))
    expect(server?.headers.get("location")).toBe(`${ORIGIN}/book-library${SHARED_CHOICE_PATH}?${SHARED_PARAM}=1`)
    const demo = await startWorker(memoryCaches(), { pagesEndInSlash: true })(share([jpeg()], `/book-library${SHARE_TARGET_PATH}/`))
    expect(demo?.headers.get("location")).toBe(`${ORIGIN}/book-library${SHARED_CHOICE_PATH}/?${SHARED_PARAM}=1`)
  })

  it("keeps the first picture when several files arrive, and skips what is not a picture", async () => {
    const caches = memoryCaches()
    const notes = new File(["hello"], "notes.txt", { type: "text/plain" })
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "page.png", { type: "image/png" })
    await startWorker(caches)(share([notes, png, jpeg()]))
    expect((await takeSharedImage(caches))?.name).toBe("page.png")
  })

  it("keeps a file name that is not plain ASCII", async () => {
    const caches = memoryCaches()
    await startWorker(caches)(share([jpeg("Umschlag – Bücher.jpg")]))
    expect((await takeSharedImage(caches))?.name).toBe("Umschlag – Bücher.jpg")
  })

  it("a share without a picture still opens the chooser, marked so it can say what happened", async () => {
    const caches = memoryCaches()
    const res = await startWorker(caches)(share([new File(["hello"], "notes.txt", { type: "text/plain" })]))
    expect(res?.headers.get("location")).toBe(`${ORIGIN}${SHARED_CHOICE_PATH}?${SHARED_PARAM}=none`)
    expect(await peekSharedImage(caches)).toBeNull()
  })

  it("a newer share replaces one that was never picked up", async () => {
    const caches = memoryCaches()
    const worker = startWorker(caches)
    await worker(share([jpeg("first.jpg")]))
    await worker(share([jpeg("second.jpg")]))
    expect((await takeSharedImage(caches))?.name).toBe("second.jpg")
    expect(await takeSharedImage(caches)).toBeNull()
  })

  it("lets every other request pass untouched", async () => {
    const worker = startWorker(memoryCaches())
    const form = () => {
      const body = new FormData()
      body.append(SHARED_IMAGE_FIELD, jpeg())
      return body
    }
    expect(await worker(new Request(`${ORIGIN}${SHARE_TARGET_PATH}`))).toBeUndefined()
    expect(await worker(new Request(`${ORIGIN}${SHARED_CHOICE_PATH}`, { method: "POST", body: form() }))).toBeUndefined()
    expect(await worker(new Request(`${ORIGIN}${SHARE_TARGET_PATH}/more`, { method: "POST", body: form() }))).toBeUndefined()
    expect(await worker(new Request(`${ORIGIN}/api/v1/images`, { method: "POST", body: form() }))).toBeUndefined()
    expect(await worker(new Request(`https://elsewhere.test${SHARE_TARGET_PATH}`, { method: "POST", body: form() }))).toBeUndefined()
  })

  it("finds nothing (and does not fail) where the browser has no Cache Storage or it refuses", async () => {
    expect(await takeSharedImage(undefined)).toBeNull()
    expect(await peekSharedImage(undefined)).toBeNull()
    const broken = { open: () => Promise.reject(new Error("SecurityError")) } as unknown as CacheStorage
    expect(await takeSharedImage(broken)).toBeNull()
  })
})
