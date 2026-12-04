import { MISSING_BOOK_TITLE } from "@/features/book/server"
import NotFound from "../not-found"
import { siteTitle } from "../site-title"

// The dev server renders this boundary for the proxy's 404 rewrite, and does not apply the root layout's title template to it.
export const metadata = { title: { absolute: siteTitle(MISSING_BOOK_TITLE) } }

export default NotFound
