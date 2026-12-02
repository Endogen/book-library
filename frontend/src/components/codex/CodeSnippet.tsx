import { cn } from "@/lib/utils"
import { CopyButton } from "./CopyButton"

interface CodeSnippetProps {
  code: string
  label: string
  /** Wrap long lines instead of scrolling sideways (commands people paste). */
  wrap?: boolean
  className?: string
}

/** A ruled, monospaced block with a copy button. Plain text on purpose: no highlighter bundle for a config file. */
export function CodeSnippet({ code, label, wrap = false, className }: CodeSnippetProps) {
  return (
    <div className={cn("relative min-w-0 border border-border bg-muted/70 dark:bg-sunken", className)}>
      <pre
        tabIndex={0}
        aria-label={label}
        className={cn("max-h-80 overflow-auto p-3 pr-3 pb-14 font-mono text-[0.8125rem] leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring sm:pb-3 sm:pr-24", wrap ? "break-all whitespace-pre-wrap" : "whitespace-pre")}
      >
        <code>{code}</code>
      </pre>
      <div className="absolute right-2 bottom-2 sm:top-2 sm:bottom-auto">
        <CopyButton text={code} label={label} />
      </div>
    </div>
  )
}
