import { ChartNoAxesCombined, DatabaseZap, Library, Settings, type LucideIcon } from "lucide-react"

export interface NavItem {
  href: string
  label: string
  icon: LucideIcon
  /** Active for this path and everything below it. */
  prefix?: boolean
}

/** Primary navigation: the ONE list the top bar, bottom nav and palette all read. */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Collection", icon: Library },
  { href: "/analytics", label: "Analytics", icon: ChartNoAxesCombined, prefix: true },
  { href: "/data", label: "Data", icon: DatabaseZap, prefix: true },
  { href: "/settings", label: "Settings", icon: Settings, prefix: true },
]

export function isActive(item: NavItem, pathname: string): boolean {
  if (item.href === "/") return pathname === "/" || pathname.startsWith("/books")
  return item.prefix ? pathname === item.href || pathname.startsWith(`${item.href}/`) : pathname === item.href
}

export const ADD_OPTIONS = [
  { href: "/add/barcode", label: "Scan a barcode", hint: "Camera or type the ISBN", icon: "barcode" },
  { href: "/add/photo", label: "Photograph the cover", hint: "We read the title for you", icon: "camera" },
  { href: "/add/manual", label: "Enter by hand", hint: "Every field, your own words", icon: "pen" },
] as const
