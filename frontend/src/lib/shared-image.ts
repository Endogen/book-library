/**
 * A picture shared to the installed Codex from another app (the manifest's `share_target`, `src/app/manifest.webmanifest`).
 * The service worker (`public/share-target.js`) answers the share POST to `/share-target`, keeps the picture in Cache
 * Storage and opens the chooser `/add/shared?shared=1` (`?shared=none` when nothing usable arrived). The chooser only
 * looks at the picture (`peekSharedImage`); the page it sends the owner to, with `?shared=1`, takes it out
 * (`takeSharedImage`): the photo flow, or a book's edit page for a new cover. These names must match that worker;
 * `shared-image.test.ts` runs the worker and these functions together.
 */

/**
 * Where shares are POSTed, and the worker's whole scope: no page lives there, so the worker never stands between a
 * page and its requests; it only answers the share and sends the browser on to the chooser.
 */
export const SHARE_TARGET_PATH = "/share-target"
/** Where the worker sends the browser: the owner chooses what the picture is for. */
export const SHARED_CHOICE_PATH = "/add/shared"
/** On the chooser and the page chosen: `1` a picture is waiting, `none` the share carried none. */
export const SHARED_PARAM = "shared"
/** The multipart field the manifest names for the shared files. */
export const SHARED_IMAGE_FIELD = "image"

const CACHE = "codex-share-target"
const KEY = "/codex-share-target/image"
const NAME_HEADER = "x-codex-file-name"

const browserCaches = (): CacheStorage | undefined => (typeof caches === "undefined" ? undefined : caches)

function nameOf(res: Response): string {
  try {
    return decodeURIComponent(res.headers.get(NAME_HEADER) ?? "")
  } catch {
    return ""
  }
}

async function read(storage: CacheStorage | undefined, take: boolean): Promise<File | null> {
  if (!storage) return null
  try {
    const cache = await storage.open(CACHE)
    const res = await cache.match(KEY)
    if (!res) return null
    if (take) await cache.delete(KEY)
    const blob = await res.blob()
    return new File([blob], nameOf(res) || "shared picture", { type: blob.type || res.headers.get("content-type") || "" })
  } catch {
    return null
  }
}

/** The waiting picture, left where it is. Null when nothing waits or the browser has no (usable) Cache Storage. */
export const peekSharedImage = (storage: CacheStorage | undefined = browserCaches()): Promise<File | null> => read(storage, false)

/**
 * Takes the waiting picture out of the stash: a second call finds nothing, so a reload or the back button does not
 * use it again. Null when nothing waits or the browser has no (usable) Cache Storage.
 */
export const takeSharedImage = (storage: CacheStorage | undefined = browserCaches()): Promise<File | null> => read(storage, true)
