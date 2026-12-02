import { cn } from "@/lib/utils"
import "./shelf.css"

const HEIGHTS = [250, 285, 262, 300, 270, 292, 258, 280, 268, 296, 255, 288]

/** Empty bookcase with ghost spines, shown while the first page loads (and before the width is measured). */
export function ShelfSkeleton({ shelves = 3, bare = false }: { shelves?: number; bare?: boolean }) {
  return (
    <div className={cn(!bare && "cx-shelf")} aria-hidden="true">
      {Array.from({ length: shelves }, (_, i) => (
        <div key={i} className="cx-bay" style={{ height: 84 + 300 + 36 }}>
          <div className="cx-back" />
          <div className="cx-board">
            <div className="cx-board-top" />
            <div className="cx-board-front" />
          </div>
          <div className="cx-wall cx-wall-l" style={{ width: 16 }} />
          <div className="cx-wall cx-wall-r" style={{ width: 16 }} />
          <div className="cx-books flex items-end gap-0.5 overflow-hidden px-5">
            {Array.from({ length: 22 }, (_, j) => (
              <span key={j} className="skeleton-paper block shrink-0 opacity-30" style={{ width: 18 + ((i * 5 + j * 7) % 4) * 6, height: HEIGHTS[(i * 3 + j) % HEIGHTS.length] }} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
