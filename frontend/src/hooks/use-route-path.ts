"use client"

import { usePathname } from "next/navigation"
import { routePath } from "@/lib/route-path"

/** `usePathname()` without the trailing slash of the static export, for comparing against the app's routes (`routePath`). */
export function useRoutePath(): string {
  return routePath(usePathname())
}
