"use client"

import type { ButtonHTMLAttributes } from "react"
import { cn } from "@/lib/utils"

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }

/** Icon button for the reader chrome: 44px target, coloured by the reading theme. */
export function ChromeButton({ label, active, className, children, ...props }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        "relative inline-grid size-11 shrink-0 place-items-center text-[var(--rd-ink)] transition-colors outline-none hover:bg-[color-mix(in_oklab,var(--rd-ink)_10%,transparent)] focus-visible:ring-2 focus-visible:ring-[var(--rd-accent)] aria-pressed:bg-[color-mix(in_oklab,var(--rd-accent)_16%,transparent)] aria-pressed:text-[var(--rd-accent)] disabled:opacity-40 [&_svg]:size-[1.15rem]",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}
