/** The site's tab-title template: every page's own title fills the `%s`. */
export const SITE_TITLE_TEMPLATE = "%s · Codex"

/** A page title as the template renders it, for the pages that must name it in full (see `book-not-found/not-found.tsx`). */
export const siteTitle = (page: string) => SITE_TITLE_TEMPLATE.replace("%s", page)
