import { connection } from "next/server"
import { Suspense } from "@/components/suspense"
import { DEMO } from "@/demo/config"

async function Connection() {
  await connection()
  return null
}

/**
 * Renders nothing; tells Next.js that the page's `bookMetadata` is meant to ask the API at request time. The title must name
 * the book as it is now (a rename shows at once), and the backend cannot invalidate a Next cache, so `"use cache"` would serve
 * stale titles. Without this marker, a page whose content is otherwise prerenderable (the edit page) fails Next's dev check
 * "encountered uncached data in `generateMetadata()`". The static export has no request time and names books from its dataset.
 */
export function RequestTimeMetadata() {
  if (DEMO) return null
  return (
    <Suspense>
      <Connection />
    </Suspense>
  )
}
