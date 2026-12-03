"use client"

import { useSearchParams } from "next/navigation"
import { useMemo } from "react"
import { parseFilters } from "@/lib/filters/codec"
import { CollectionPage } from "./collection-page"

/**
 * `/` for a static export, which has no request to read the URL from and no server to prefetch from: the filters come
 * from the address bar in the browser and the first page loads from the (in-browser) API like any other query.
 */
export function CollectionStatic() {
  const params = useSearchParams()
  const key = params.toString()
  const filters = useMemo(() => parseFilters(new URLSearchParams(key)), [key])
  return <CollectionPage initialFilters={filters} initialPage={undefined} defaultView={undefined} />
}
