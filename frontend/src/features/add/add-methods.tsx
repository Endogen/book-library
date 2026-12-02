import { ArrowUpRight, Barcode, Camera, PenLine, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { cn } from "@/lib/utils"

interface Method {
  href: string
  title: string
  blurb: string
  detail: string
  icon: LucideIcon
  badge?: string
}

const METHODS: readonly Method[] = [
  {
    href: "/add/barcode",
    title: "Scan or type the barcode",
    blurb: "Point the camera at the ISBN, or type it. Several books in a row? Switch on batch mode.",
    detail: "Fastest. Details and cover come from the providers.",
    icon: Barcode,
    badge: "Fastest",
  },
  {
    href: "/add/photo",
    title: "Photograph the cover",
    blurb: "No barcode, or an old edition? The title and author are read from the picture, right in your browser.",
    detail: "Your photo can become the cover.",
    icon: Camera,
  },
  {
    href: "/add/manual",
    title: "Enter it by hand",
    blurb: "Every field in your own words: for privately printed, handmade or very rare books.",
    detail: "Drafts are kept while you type.",
    icon: PenLine,
  },
]

/** Entry of the add wizard: three large angular cards, one per way in. */
export function AddMethods() {
  return (
    <ul className="grid gap-4 md:grid-cols-3" data-testid="add-methods">
      {METHODS.map((m, i) => (
        <li key={m.href}>
          <Link
            href={m.href}
            className="group relative flex h-full min-h-44 flex-col border border-rule-strong bg-card p-5 outline-none transition-[transform,box-shadow,border-color] hover:-translate-y-0.5 hover:border-brass hover:shadow-paper focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background md:min-h-64 md:p-6"
          >
            <span aria-hidden="true" className="chamfer chamfer-tr absolute top-0 right-0 size-9 bg-brass/25 transition-colors group-hover:bg-brass/50 [--chamfer:36px]" />
            <span className="mb-4 flex items-center gap-3 md:mb-8">
              <span className={cn("flex size-12 items-center justify-center border border-border bg-muted text-brass-text md:size-14")}>
                <m.icon className="size-6 md:size-7" strokeWidth={1.4} aria-hidden="true" />
              </span>
              <span className="numeric text-sm text-muted-foreground">0{i + 1}</span>
              {m.badge && <span className="small-caps border border-brass/60 bg-brass/10 px-1.5 py-0.5 text-[0.6875rem] tracking-wider">{m.badge}</span>}
            </span>
            <h2 className="font-display text-xl leading-snug font-medium md:text-2xl">{m.title}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{m.blurb}</p>
            <p className="mt-auto flex items-center justify-between gap-2 pt-5 text-xs text-muted-foreground">
              <span>{m.detail}</span>
              <ArrowUpRight className="size-5 shrink-0 text-brass-text transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
            </p>
          </Link>
        </li>
      ))}
    </ul>
  )
}
