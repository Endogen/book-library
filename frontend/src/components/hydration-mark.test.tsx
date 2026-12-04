// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { HydrationMark } from "./hydration-mark"

const flag = () => document.documentElement.dataset.hydrated

/** A mark as it sits in server HTML that React has not hydrated yet. */
function serverMark(): HTMLElement {
  const mark = document.body.appendChild(document.createElement("span"))
  mark.hidden = true
  mark.setAttribute("data-hydration-mark", "")
  return mark
}

describe("the page's hydrated flag", () => {
  let root: Root
  beforeEach(() => {
    delete document.documentElement.dataset.hydrated
    document.body.replaceChildren()
    root = createRoot(document.body.appendChild(document.createElement("div")))
  })
  afterEach(async () => {
    await act(async () => root.unmount())
  })

  const mount = (count: number) => act(async () => root.render(<>{Array.from({ length: count }, (_, i) => <HydrationMark key={i} />)}</>))

  it("is set once every mark in the document is live", async () => {
    await mount(2)
    expect(flag()).toBe("true")
  })

  it("is not set while a part of the page is still server HTML (a boundary that hydrates later)", async () => {
    serverMark()
    await mount(2)
    expect(flag()).toBeUndefined()
  })

  it("is set when the last waiting part hydrates, whatever the order", async () => {
    const waiting = serverMark()
    await mount(1)
    expect(flag()).toBeUndefined()
    waiting.remove() // React replaces the server HTML with the hydrated part, which brings its own mark
    await mount(2)
    expect(flag()).toBe("true")
  })
})
