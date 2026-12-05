/**
 * The current path as the app's own routes spell it: no trailing slash, except the root. `usePathname()` ends in a slash in
 * the static export (`trailingSlash: true`, every page is a folder) and on the server when the address was typed with one
 * (`skipTrailingSlashRedirect` keeps it), so compare paths through this, never `usePathname()` as it comes.
 */
export function routePath(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/"
}
