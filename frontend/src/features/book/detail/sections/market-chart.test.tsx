import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { SeriesPoint } from "../../lib/price"
import MarketChart from "./market-chart"

const WIDTH = 600
const HEIGHT = 220

const point = (month: number, price: number): SeriesPoint => {
  const label = `2024-${String(month).padStart(2, "0")}-14T08:00:00Z`
  return { t: Date.parse(label), price, label }
}
const POINTS = [point(5, 340), point(6, 357), point(7, 377.4), point(8, 408), point(9, 431.8), point(10, 465.8)]

const slider = () => screen.getByRole("slider", { name: "Quote" })
const tooltip = () => screen.getByRole("tooltip")

describe("MarketChart", () => {
  beforeEach(() => {
    // jsdom has no layout: give every box the chart's size so the viewport renders the plot.
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(WIDTH)
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(HEIGHT)
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: WIDTH, bottom: HEIGHT, width: WIDTH, height: HEIGHT, toJSON: () => ({}) })
  })
  afterEach(() => vi.restoreAllMocks())

  it("summarises the history and draws money ticks, the quote dates and one dot per quote", () => {
    const { container } = render(<MarketChart points={POINTS} currency="EUR" paid={null} />)
    expect(screen.getByRole("group", { name: "Price history, 6 quotes, from €340.00 to €465.80" })).toBeInTheDocument()
    const text = [...container.querySelectorAll("text")].map((t) => t.textContent)
    expect(text).toEqual(expect.arrayContaining(["€300", "€400", "€500", "May 14", "Oct 14"]))
    expect(text.some((t) => t?.endsWith(".00"))).toBe(false)
    expect(container.querySelectorAll("circle")).toHaveLength(POINTS.length)
    expect(container.querySelector("[data-paid]")).toBeNull()
  })

  it("draws what was paid as a labelled reference line inside the value range", () => {
    const { container } = render(<MarketChart points={POINTS.slice(2)} currency="EUR" paid={200} />)
    const paid = container.querySelector("[data-paid]")
    expect(paid).toHaveTextContent("Paid")
    expect(Number(paid?.querySelector("line")?.getAttribute("y1"))).toBeLessThan(HEIGHT - 30)
    expect(screen.getAllByText(/^€\d+$/).map((t) => t.textContent)).toContain("€200")
  })

  it("shows the quote nearest the pointer with its price and time, and hides it when the pointer leaves", () => {
    const { container } = render(<MarketChart points={POINTS} currency="EUR" paid={null} />)
    fireEvent.pointerMove(slider(), { clientX: WIDTH - 14, clientY: 50, pointerType: "mouse" })
    expect(tooltip()).toHaveTextContent("€465.80")
    expect(tooltip()).toHaveTextContent("Oct 14, 2024")
    expect(container.querySelector("[data-active]")).not.toBeNull()
    fireEvent.pointerLeave(slider(), { pointerType: "mouse" })
    expect(screen.queryByRole("tooltip")).toBeNull()
    expect(container.querySelector("[data-active]")).toBeNull()
  })

  it("steps through the quotes with the keyboard and announces each one", () => {
    render(<MarketChart points={POINTS} currency="EUR" paid={null} />)
    act(() => slider().focus())
    expect(tooltip()).toHaveTextContent("€465.80")
    fireEvent.keyDown(slider(), { key: "ArrowLeft" })
    expect(tooltip()).toHaveTextContent("€431.80")
    expect(slider()).toHaveAttribute("aria-valuetext", expect.stringContaining("Sep 14, 2024"))
    fireEvent.keyDown(slider(), { key: "Home" })
    expect(tooltip()).toHaveTextContent("€340.00")
    expect(slider()).toHaveAttribute("aria-valuenow", "1")
    act(() => slider().blur())
    expect(screen.queryByRole("tooltip")).toBeNull()
  })

  it("draws a single quote without failing and nothing at all without quotes", () => {
    const { container, rerender } = render(<MarketChart points={POINTS.slice(0, 1)} currency="USD" paid={null} />)
    expect(container.querySelectorAll("circle")).toHaveLength(1)
    expect(container.querySelector("path")?.getAttribute("d")).not.toContain("NaN")
    rerender(<MarketChart points={[]} currency="USD" paid={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})
