// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { HydrationMark, resetHydrationMarks } from "./hydration-mark"

const flag = () => document.documentElement.dataset.hydrated

describe("the page's hydrated flag", () => {
  let root: Root
  beforeEach(() => {
    resetHydrationMarks()
    delete document.documentElement.dataset.hydrated
    root = createRoot(document.body.appendChild(document.createElement("div")))
  })
  afterEach(async () => {
    await act(async () => root.unmount())
  })

  const mount = (parts: Array<"root" | "topbar" | "bottomnav">) =>
    act(async () => root.render(<>{parts.map((p) => <HydrationMark key={p} part={p} />)}</>))

  it("is not set while a part of the page (a Suspense boundary that hydrates later) is still dehydrated", async () => {
    await mount(["root", "topbar"])
    expect(flag()).toBeUndefined()
  })

  it("is set once every part has hydrated: from then on a click lands on live code", async () => {
    await mount(["root", "topbar"])
    await mount(["root", "topbar", "bottomnav"])
    expect(flag()).toBe("true")
  })

  it("does not depend on the order the parts hydrate in", async () => {
    await mount(["bottomnav"])
    await mount(["bottomnav", "root"])
    expect(flag()).toBeUndefined()
    await mount(["bottomnav", "root", "topbar"])
    expect(flag()).toBe("true")
  })
})
