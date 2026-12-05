"use client"

import { useRoutePath } from "@/hooks/use-route-path"
import { Barcode, Camera, PenLine, Plus } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useAuth } from "@/lib/api/hooks"
import { cn } from "@/lib/utils"
import { ADD_OPTIONS, isActive, navItemsFor } from "./nav"

const ADD_ICONS = { barcode: Barcode, camera: Camera, pen: PenLine } as const

/** Bottom sheet with the three ways to add a book (mobile entry point of the add flow). */
export function AddSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter()
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="safe-pb gap-0 p-0">
        <SheetHeader className="p-5 pb-3">
          <p className="eyebrow">Add to the collection</p>
          <SheetTitle className="font-display text-xl">How would you like to add it?</SheetTitle>
          <SheetDescription>Barcode is fastest. The cover photo works when there is no barcode.</SheetDescription>
        </SheetHeader>
        <ul className="divide-y divide-border border-t border-border">
          {ADD_OPTIONS.map((opt) => {
            const Icon = ADD_ICONS[opt.icon]
            return (
              <li key={opt.href}>
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false)
                    router.push(opt.href)
                  }}
                  className="flex min-h-16 w-full items-center gap-4 px-5 py-3 text-left outline-none hover:bg-accent focus-visible:bg-accent"
                >
                  <span className="flex size-10 items-center justify-center border border-border bg-muted text-brass-text">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block font-medium">{opt.label}</span>
                    <span className="block text-sm text-muted-foreground">{opt.hint}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </SheetContent>
    </Sheet>
  )
}

/** Mobile (<768px) bottom navigation + floating "+" (owner only). */
export function BottomNav() {
  const pathname = useRoutePath()
  const { authenticated } = useAuth()
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  // The add and edit pages have their own sticky actions; the "+" would sit on top of them.
  const showFab = authenticated && !/^\/add(\/|$)|\/edit$/.test(pathname)
  // On the wishlist the "+" adds a wanted book (its dialog lives in `?add=`), not a book of the collection.
  const onWishlist = pathname === "/wishlist"
  return (
    <>
      {showFab && (
        <div className="pointer-events-none fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-40 md:hidden">
          <button
            type="button"
            aria-label={onWishlist ? "Add a wanted book" : "Add a book"}
            onClick={() => (onWishlist ? router.replace("/wishlist?add=isbn", { scroll: false }) : setAdding(true))}
            className="paper-drop-lifted pointer-events-auto block outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <span className="chamfer chamfer-tl flex size-14 items-center justify-center bg-[linear-gradient(180deg,#d9b966,#a98433)] text-[#1b1612] [--chamfer:14px] active:translate-y-px">
              <Plus className="size-7" strokeWidth={2.25} aria-hidden="true" />
            </span>
          </button>
        </div>
      )}
      <AddSheet open={adding} onOpenChange={setAdding} />
      <nav
        aria-label="Primary"
        className="safe-pb fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 shadow-[0_-1px_0_rgb(var(--shadow-rgb)/0.04),0_-8px_16px_-12px_rgb(var(--shadow-rgb)/0.3)] backdrop-blur-md md:hidden"
      >
        <ul className="mx-auto grid max-w-md auto-cols-fr grid-flow-col">
          {navItemsFor(authenticated).map((item) => {
            const active = isActive(item, pathname)
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-14 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium text-muted-foreground outline-none focus-visible:bg-accent",
                    active && "text-foreground",
                  )}
                >
                  {active && <span className="absolute top-0 h-0.5 w-8 bg-brass" />}
                  <item.icon className="size-5" aria-hidden="true" />
                  {item.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </>
  )
}
