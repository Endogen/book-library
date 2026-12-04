import { vi } from "vitest"

/** A scriptable XMLHttpRequest for `postForm` / `uploadFile` tests. Install with `installFakeXhr()`; each `send` is queued in `sent`. */
export class FakeXhr {
  static all: FakeXhr[] = []
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  status = 200
  responseText = ""
  withCredentials = false
  url = ""
  body: unknown

  open(_method: string, url: string) {
    this.url = url
  }
  setRequestHeader() {}
  send(body: unknown) {
    this.body = body
    FakeXhr.all.push(this)
  }
  abort() {
    this.onabort?.()
  }
  /** Answer this request. */
  reply(status: number, json: unknown) {
    this.status = status
    this.responseText = JSON.stringify(json)
    this.onload?.()
  }
  field(name: string): string | null {
    return (this.body as FormData).get(name) as string | null
  }
}

export function installFakeXhr() {
  FakeXhr.all = []
  vi.stubGlobal("XMLHttpRequest", FakeXhr)
  return {
    requests: () => FakeXhr.all,
    last: () => FakeXhr.all[FakeXhr.all.length - 1],
  }
}
