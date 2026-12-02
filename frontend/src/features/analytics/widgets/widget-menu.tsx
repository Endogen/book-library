"use client"

import { Download, Ellipsis, ImageDown, Maximize2, Microscope, Table2, ChartColumn } from "lucide-react"
import Link from "next/link"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { AnalyticsQueryResult } from "@/lib/api/schemas/analytics"
import { downloadPng, downloadSvg, findChartSvg } from "../charts/export"
import { downloadBlob, toCsv } from "../model/csv"

export type ViewMode = "chart" | "table"

export interface WidgetMenuProps {
  title: string
  result: AnalyticsQueryResult | null
  view: ViewMode
  onView: (view: ViewMode) => void
  /** Container of the rendered chart (for PNG / SVG export). */
  chartRoot: () => HTMLElement | null
  exploreHref: string | null
  onFocus?: () => void
  canTable: boolean
}

const slug = (s: string) => s.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "data"

export function WidgetMenu({ title, result, view, onView, chartRoot, exploreHref, onFocus, canTable }: WidgetMenuProps) {
  const svg = () => findChartSvg(chartRoot())
  const exportImage = (kind: "png" | "svg") => {
    const el = svg()
    if (!el) return toast.error("Switch to the chart view to download an image.")
    return kind === "svg" ? downloadSvg(el, title) : downloadPng(el, title).catch(() => toast.error("Could not render the image."))
  }
  return (
    <>
      {canTable && result && (
        <Button variant="ghost" size="icon-sm" aria-pressed={view === "table"} aria-label={view === "table" ? "View as chart" : "View as table"} title={view === "table" ? "View as chart" : "View as table"} onClick={() => onView(view === "table" ? "chart" : "table")}>
          {view === "table" ? <ChartColumn aria-hidden="true" /> : <Table2 aria-hidden="true" />}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${title}: more actions`} />}>
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {onFocus && (
            <DropdownMenuItem onClick={onFocus}>
              <Maximize2 aria-hidden="true" /> Full screen
            </DropdownMenuItem>
          )}
          {exploreHref && (
            <DropdownMenuItem render={<Link href={exploreHref} />}>
              <Microscope aria-hidden="true" /> Open in Explorer
            </DropdownMenuItem>
          )}
          {result && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => downloadBlob(`${slug(title)}.csv`, toCsv(result), "text/csv;charset=utf-8")}>
                <Download aria-hidden="true" /> Download CSV
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportImage("png")}>
                <ImageDown aria-hidden="true" /> Download PNG
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportImage("svg")}>
                <ImageDown aria-hidden="true" /> Download SVG
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
