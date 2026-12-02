import Link from "next/link"
import { cn } from "@/lib/utils"

/** Wordmark: a closed book with a ribbon marker, then "Codex" in the display serif. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={cn("size-7", className)} aria-hidden="true">
      <path d="M5 3h16l2 2v20H7a2 2 0 0 1-2-2z" fill="var(--oxblood)" />
      <path d="M5 3h16l2 2v20H7a2 2 0 0 1-2-2z" fill="none" stroke="var(--brass)" strokeWidth="1" />
      <path d="M8.5 3v22" stroke="rgb(0 0 0 / 0.35)" strokeWidth="1" />
      <path d="M9.5 3v22" stroke="rgb(255 255 255 / 0.2)" strokeWidth="0.8" />
      <path d="M17 3v11l2-1.6 2 1.6V3z" fill="var(--brass)" />
      <rect x="11.5" y="17" width="8" height="1.2" fill="var(--brass)" opacity="0.8" />
      <rect x="11.5" y="20" width="5" height="1.2" fill="var(--brass)" opacity="0.6" />
    </svg>
  )
}

export function Brand({ className }: { className?: string }) {
  return (
    <Link href="/" aria-label="Codex — collection" className={cn("group inline-flex items-center gap-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
      <BrandMark className="transition-transform duration-200 group-hover:-rotate-3" />
      <span className="font-display text-[1.375rem] md:max-lg:hidden leading-none font-semibold tracking-tight">Codex</span>
    </Link>
  )
}
