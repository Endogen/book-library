import { cn } from "@/lib/utils"

/** Paper-toned shimmer; falls back to a flat tone under reduced motion (see globals.css). */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("skeleton-paper", className)}
      {...props}
    />
  )
}

export { Skeleton }
