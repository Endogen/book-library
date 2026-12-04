import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

/**
 * Codex button: a cloth-bound rectangle. Square corners, hairline edge, a lit top
 * edge and a pressed state that drops 1px. `touch:` sizes guarantee 44px targets.
 */
const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center gap-2 border border-transparent text-sm font-medium tracking-[0.01em] whitespace-nowrap transition-[background-color,color,border-color,box-shadow,transform] duration-150 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/30 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "cloth border-[color-mix(in_oklab,var(--primary),black_25%)] bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_1px_0_rgb(var(--shadow-rgb)/0.3)] hover:bg-[color-mix(in_oklab,var(--primary),white_9%)]",
        brass:
          "border-[color-mix(in_oklab,var(--brass),black_30%)] bg-[linear-gradient(180deg,color-mix(in_oklab,var(--brass),white_22%),var(--brass))] text-[#1b1612] shadow-[inset_0_1px_0_rgb(255_255_255/0.45),0_1px_0_rgb(var(--shadow-rgb)/0.3)] hover:brightness-105",
        outline:
          "border-input bg-paper-raised text-foreground shadow-[0_1px_0_rgb(var(--shadow-rgb)/0.06)] hover:bg-accent aria-expanded:bg-accent dark:bg-card",
        secondary:
          "border-border bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklab,var(--secondary),var(--foreground)_7%)] aria-expanded:bg-secondary",
        ghost: "text-foreground hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent",
        destructive:
          "border-destructive/50 bg-transparent text-destructive hover:bg-destructive hover:text-[#fff7f2] focus-visible:ring-destructive/50",
        link: "text-brass-text underline decoration-brass/60 underline-offset-4 hover:decoration-current",
      },
      size: {
        default:
          "h-9 px-3.5 touch:h-11 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: "h-7 gap-1 px-2 text-xs touch:h-9 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 px-2.5 text-[0.8125rem] touch:h-10 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 px-5 text-[0.9375rem]",
        icon: "size-9 touch:size-11",
        "icon-xs": "size-7 touch:size-9 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8 touch:size-11",
        "icon-lg": "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
