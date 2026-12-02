"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"

/** Toasts as slips of paper: square, hairline, brass edge on the leading side. */
function Toaster(props: ToasterProps) {
  const { resolvedTheme } = useTheme()
  return (
    <Sonner
      theme={(resolvedTheme as ToasterProps["theme"]) ?? "system"}
      position="bottom-right"
      offset={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)", right: 16 }}
      mobileOffset={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)", left: 16, right: 16 }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "flex w-full items-start gap-3 border border-border border-l-[3px] border-l-brass bg-popover px-4 py-3 text-sm text-popover-foreground shadow-lifted",
          title: "font-medium",
          description: "text-muted-foreground",
          success: "border-l-success",
          error: "border-l-destructive",
          actionButton: "ml-auto border border-input bg-card px-2.5 py-1 text-xs font-medium hover:bg-accent",
          cancelButton: "px-2 py-1 text-xs text-muted-foreground",
          icon: "mt-0.5",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
