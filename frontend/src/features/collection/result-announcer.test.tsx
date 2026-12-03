import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ResultAnnouncer } from "./result-announcer"

const region = () => screen.getByRole("status")

describe("ResultAnnouncer", () => {
  it("is a polite live region that stays silent on first render", () => {
    render(<ResultAnnouncer total={42} settled signature="" />)
    expect(region()).toHaveAttribute("aria-live", "polite")
    expect(region()).toBeEmptyDOMElement()
  })

  it("announces the new count once the filtered result has settled", () => {
    const { rerender } = render(<ResultAnnouncer total={42} settled signature="" />)
    rerender(<ResultAnnouncer total={7} settled signature="q=dune" />)
    expect(region()).toHaveTextContent("7 books")
  })

  it("says so when nothing matches, and uses the singular for one book", () => {
    const { rerender } = render(<ResultAnnouncer total={42} settled signature="" />)
    rerender(<ResultAnnouncer total={0} settled signature="q=zzz" />)
    expect(region()).toHaveTextContent("No books match")
    rerender(<ResultAnnouncer total={1} settled signature="q=z" />)
    expect(region()).toHaveTextContent(/^1 book$/)
  })

  it("does not announce the stale count while the new result is still loading", () => {
    const { rerender } = render(<ResultAnnouncer total={42} settled signature="" />)
    rerender(<ResultAnnouncer total={42} settled={false} signature="q=dune" />)
    expect(region()).toBeEmptyDOMElement()
    rerender(<ResultAnnouncer total={7} settled signature="q=dune" />)
    expect(region()).toHaveTextContent("7 books")
  })

  it("announces a changed filter even when it leaves the count unchanged", () => {
    const { rerender } = render(<ResultAnnouncer total={5} settled signature="" />)
    rerender(<ResultAnnouncer total={5} settled signature="sort=title" />)
    expect(region()).toHaveTextContent("5 books")
  })

  it("stays silent when the same result is refetched or paged", () => {
    const { rerender } = render(<ResultAnnouncer total={5} settled signature="q=a" />)
    rerender(<ResultAnnouncer total={5} settled={false} signature="q=a" />)
    rerender(<ResultAnnouncer total={5} settled signature="q=a" />)
    expect(region()).toBeEmptyDOMElement()
  })

  it("waits for real data: an unsettled first render announces nothing later either", () => {
    const { rerender } = render(<ResultAnnouncer total={0} settled={false} signature="" />)
    rerender(<ResultAnnouncer total={42} settled signature="" />)
    expect(region()).toBeEmptyDOMElement()
  })
})
