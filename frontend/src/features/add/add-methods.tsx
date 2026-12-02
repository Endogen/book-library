import { Barcode, Camera, PenLine } from "lucide-react"
import Link from "next/link"
import { PaperCard } from "@/components/codex/PaperCard"
import { ADD_OPTIONS } from "@/components/shell/nav"

const ICONS = { barcode: Barcode, camera: Camera, pen: PenLine } as const

/** Entry of the add wizard: the three ways in. Wave 3 builds each destination. */
export function AddMethods() {
  return (
    <ul className="grid gap-4 sm:grid-cols-3">
      {ADD_OPTIONS.map((opt) => {
        const Icon = ICONS[opt.icon]
        return (
          <li key={opt.href}>
            <Link href={opt.href} className="block outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background">
              <PaperCard interactive padding="lg" className="h-full">
                <Icon className="mb-5 size-8 text-brass-text" strokeWidth={1.25} aria-hidden="true" />
                <h2 className="font-display text-lg font-medium">{opt.label}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{opt.hint}</p>
              </PaperCard>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
