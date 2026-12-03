"use client"

import { hierarchy, treemap, treemapSquarify, type HierarchyRectangularNode } from "d3-hierarchy"
import { formatShare } from "../model/format"
import { fitText, textWidth } from "./axis"
import { ChartViewport, type Size } from "./kit"
import { MarkGroup, type TipHelpers } from "./mark"
import { CLICK_HINT, categoryColor, type ChartProps } from "./types"

interface Root {
  children?: Root[]
  index: number
  value: number
}

type Inner = ChartProps & { size: Size; helpers: TipHelpers }

export function TreemapChart(props: ChartProps) {
  return (
    <ChartViewport selecting={(props.interaction?.selected?.size ?? 0) > 0} label={props.label}>
      {(size, helpers) => <Tiles {...props} size={size} helpers={helpers} />}
    </ChartViewport>
  )
}

/** Area-proportional tiles. Negative and empty categories are dropped (area cannot show them). */
function Tiles({ data, fmt, interaction, colors, size, helpers, label, locale }: Inner) {
  const leaves: Root[] = data.categories.flatMap((_, index) => {
    const value = data.series.reduce((n, _s, s) => n + Math.max(0, data.values[s][index] ?? 0), 0)
    return value > 0 ? [{ index, value }] : []
  })
  const root = hierarchy<Root>({ index: -1, value: 0, children: leaves }).sum((d) => (d.children ? 0 : d.value)).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
  treemap<Root>().tile(treemapSquarify).size([size.width, size.height]).paddingInner(2).round(true)(root)
  const total = leaves.reduce((n, l) => n + l.value, 0)
  return (
    <svg width={size.width} height={size.height} role="img" aria-label={label} className="block">
      {(root as HierarchyRectangularNode<Root>).leaves().map((node, k) => {
        const { index } = node.data
        const cat = data.categories[index]
        const w = node.x1 - node.x0
        const h = node.y1 - node.y0
        const fill = categoryColor(cat.label, index, colors)
        const share = total > 0 ? (node.data.value / total) * 100 : 0
        const canLabel = w > 54 && h > 30
        return (
          <MarkGroup
            key={cat.key}
            row={data.rows[0][index]}
            label={`${cat.label}: ${fmt(0, node.data.value)}, ${formatShare(share, locale)}`}
            interaction={interaction}
            tabbable={k === 0}
            helpers={helpers}
            content={{
              title: cat.label,
              rows: [
                { label: data.series[0].label, value: fmt(0, node.data.value) },
                { label: "Share of shown", value: formatShare(share, locale) },
              ],
              hint: interaction?.onMark ? CLICK_HINT : undefined,
            }}
          >
            <rect x={node.x0} y={node.y0} width={w} height={h} fill={fill} fillOpacity={0.85} stroke="var(--card)" className="a-fade" style={{ ["--i" as string]: k }} />
            {canLabel && (
              <>
                <text x={node.x0 + 6} y={node.y0 + 15} className="a-halo fill-foreground text-[11px] font-medium" pointerEvents="none">
                  {fitText(cat.label, w - 12, 11)}
                </text>
                <text x={node.x0 + 6} y={node.y0 + 29} className="a-halo fill-foreground text-[10px]" style={{ fontVariantNumeric: "tabular-nums" }} pointerEvents="none">
                  {textWidth(fmt(0, node.data.value, true), 10) < w - 12 ? fmt(0, node.data.value, true) : ""}
                </text>
              </>
            )}
          </MarkGroup>
        )
      })}
    </svg>
  )
}
