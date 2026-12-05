import { formatCurrency } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { WishSummary } from "./model"

/** The page's running total, set like the foot of a ledger page: figures over small labels, hairlines between. */
export function WishLedger({ summary, locale }: { summary: WishSummary; locale: string }) {
  const [main, ...others] = summary.totals
  const cells = [
    { label: summary.count === 1 ? "book wanted" : "books wanted", value: String(summary.count) },
    { label: "high priority", value: String(summary.byPriority.high) },
    {
      label: "at today's prices",
      detail: summary.priced === summary.count ? null : `, ${summary.priced} of ${summary.count} priced`,
      value: main ? formatCurrency(main.amount, main.currency, locale) : "—",
      extra: others.map((t) => `+ ${formatCurrency(t.amount, t.currency, locale)}`).join(" "),
    },
    { label: "at or under your price", value: String(summary.atTarget), accent: summary.atTarget > 0 },
  ]
  return (
    <dl aria-label="Wishlist totals" className="mb-5 grid grid-cols-4 border-y border-border sm:mb-6" data-testid="wish-ledger">
      {cells.map((cell, i) => (
        <div key={cell.label} className={cn("min-w-0 border-border px-2 py-2.5 first:pl-0 sm:px-4 sm:py-3 sm:first:pl-4", i > 0 && "border-l")}>
          <dt className="sr-only">
            {cell.label}
            {"detail" in cell && cell.detail}
          </dt>
          <dd className={cn("numeric font-display text-lg leading-none sm:text-2xl", cell.accent && "text-success")}>
            {cell.value}
            {cell.extra && <span className="mt-1 block font-sans text-xs text-muted-foreground sm:mt-0 sm:ml-1.5 sm:inline sm:text-sm">{cell.extra}</span>}
          </dd>
          <dd aria-hidden="true" className="mt-1.5 text-[0.6875rem] leading-snug text-muted-foreground sm:text-xs">
            {cell.label}
            {"detail" in cell && cell.detail && <span className="hidden sm:inline">{cell.detail}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
