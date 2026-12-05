import { routePath } from "@/lib/route-path"
import { Bookmark, ChartNoAxesCombined, Library, Settings, type LucideIcon } from "lucide-react"

export interface NavItem {
  href: string
  label: string
  icon: LucideIcon
  /** Active for this path and everything below it. */
  prefix?: boolean
  /** Only the signed-in owner sees it (its page and API are private). */
  ownerOnly?: boolean
}

/** Primary navigation: the ONE list the top bar, bottom nav and palette all read. */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Collection", icon: Library },
  { href: "/wishlist", label: "Wishlist", icon: Bookmark, ownerOnly: true },
  { href: "/analytics", label: "Analytics", icon: ChartNoAxesCombined, prefix: true },
  { href: "/settings", label: "Settings", icon: Settings, prefix: true },
]

/** The entries this viewer gets: owner-only ones need a signed-in owner. */
export function navItemsFor(authenticated: boolean): readonly NavItem[] {
  return authenticated ? NAV_ITEMS : NAV_ITEMS.filter((item) => !item.ownerOnly)
}

export function isActive(item: NavItem, current: string): boolean {
  const pathname = routePath(current)
  if (item.href === "/") return pathname === "/" || pathname.startsWith("/books")
  return item.prefix ? pathname === item.href || pathname.startsWith(`${item.href}/`) : pathname === item.href
}

export const ADD_OPTIONS = [
  { href: "/add/barcode", label: "Scan a barcode", hint: "Camera or type the ISBN", icon: "barcode" },
  { href: "/add/photo", label: "Photograph the cover", hint: "We read the title for you", icon: "camera" },
  { href: "/add/manual", label: "Enter by hand", hint: "Every field, your own words", icon: "pen" },
] as const
