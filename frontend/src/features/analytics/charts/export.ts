/**
 * Chart export: serialises a rendered chart's <svg> to a standalone SVG (CSS variables and classes resolved to
 * concrete values, paper background added) or rasterises it to PNG. Browser-only.
 */
import { downloadBlob } from "../model/csv"

const COPIED = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-dasharray",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "font-variant-numeric",
  "text-anchor",
  "dominant-baseline",
  "paint-order",
] as const

/** Inlines the computed paint/typography of every element so the SVG renders the same outside the page. */
function inlineStyles(source: Element, copy: Element) {
  const computed = getComputedStyle(source)
  const style = (copy as SVGElement).style
  for (const prop of COPIED) style.setProperty(prop, computed.getPropertyValue(prop))
  const from = [...source.children]
  const to = [...copy.children]
  from.forEach((child, i) => to[i] && inlineStyles(child, to[i]))
}

export function serializeSvg(svg: SVGSVGElement): { markup: string; width: number; height: number } {
  const box = svg.getBoundingClientRect()
  const width = Math.round(box.width) || Number(svg.getAttribute("width")) || 600
  const height = Math.round(box.height) || Number(svg.getAttribute("height")) || 360
  const copy = svg.cloneNode(true) as SVGSVGElement
  inlineStyles(svg, copy)
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg")
  copy.setAttribute("width", String(width))
  copy.setAttribute("height", String(height))
  const paper = getComputedStyle(document.body).backgroundColor || "#fff"
  const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect")
  bg.setAttribute("x", "-9999")
  bg.setAttribute("y", "-9999")
  bg.setAttribute("width", "99999")
  bg.setAttribute("height", "99999")
  bg.setAttribute("fill", paper)
  copy.insertBefore(bg, copy.firstChild)
  return { markup: new XMLSerializer().serializeToString(copy), width, height }
}

const safeName = (name: string) => name.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "chart"

export function downloadSvg(svg: SVGSVGElement, name: string): void {
  downloadBlob(`${safeName(name)}.svg`, serializeSvg(svg).markup, "image/svg+xml")
}

export async function downloadPng(svg: SVGSVGElement, name: string, scale = 2): Promise<void> {
  const { markup, width, height } = serializeSvg(svg)
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const canvas = document.createElement("canvas")
    canvas.width = width * scale
    canvas.height = height * scale
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas is not available")
    ctx.scale(scale, scale)
    ctx.drawImage(img, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
    if (blob) downloadBlob(`${safeName(name)}.png`, blob, "image/png")
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The chart's main SVG inside a container (donut and calendar included); null for HTML-only charts (tables). */
export const findChartSvg = (root: HTMLElement | null): SVGSVGElement | null => root?.querySelector<SVGSVGElement>("svg[role='img']") ?? null
