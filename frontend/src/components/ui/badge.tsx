import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

/** Labels read like small cloth tags / library stamps: small caps, square, hairline. */
const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden border border-transparent px-1.5 text-[0.6875rem] leading-none font-semibold tracking-[0.1em] whitespace-nowrap uppercase transition-colors focus-visible:ring-2 focus-visible:ring-ring/70 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-invalid:border-destructive [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:opacity-90",
        secondary: "bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        destructive: "border-destructive/40 bg-destructive/10 text-destructive",
        outline: "border-rule-strong text-foreground [a]:hover:bg-accent",
        ghost: "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        link: "text-brass-text underline-offset-4 hover:underline",
        brass: "border-brass/50 bg-brass/15 text-brass-text",
        forest: "border-forest/40 bg-forest/12 text-forest",
        navy: "border-navy/40 bg-navy/12 text-navy",
        oxblood: "border-oxblood/40 bg-oxblood/10 text-oxblood",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  })
}

export { Badge, badgeVariants }
