import type { NextConfig } from "next"
import { contentSecurityPolicy } from "./src/lib/csp"

/** Where /api/* and /mcp/* are proxied to. Server-side only. */
const BACKEND = (process.env.BOOKLIB_BACKEND_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "")

/**
 * The browser-only demo (GitHub Pages): a static export whose `/api/v1/*` is answered inside the visitor's browser
 * (see src/demo). It has no server, so no rewrites, redirects or headers, and it lives below a base path.
 */
const DEMO = process.env.NEXT_PUBLIC_DEMO === "1"
const BASE_PATH = DEMO ? (process.env.NEXT_PUBLIC_BASE_PATH ?? "") : ""

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy({ dev: process.env.NODE_ENV === "development" }) },
  // Browsers ignore this over plain http (localhost); behind a TLS proxy it pins the site to https.
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  // Camera is needed for barcode scanning / cover photos; everything else stays off.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
]

/** What only a running server can do: proxy the backend, redirect legacy URLs, set response headers. */
const serverOnly: NextConfig = {
  // The backend serves /mcp/ with a trailing slash; do not let Next strip it. Server builds only: the flag also stops Next's
  // client from normalising hrefs, and the export needs its router to add the slash (`/add/photo/?step=read`), or a soft
  // navigation asks the static host for `add/photo.txt`, 404s and falls back to a full load (losing a picked photo).
  skipTrailingSlashRedirect: true,
  // The container image (frontend/Dockerfile) runs the self-contained server; `npm start` keeps using the normal build.
  ...(process.env.NEXT_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${BACKEND}/api/:path*` },
      { source: "/mcp/:path*", destination: `${BACKEND}/mcp/:path*` },
      { source: "/llms.txt", destination: `${BACKEND}/llms.txt` },
    ]
  },
  async redirects() {
    // The analytics platform replaced the fixed stats page; import & export became a Settings section.
    // Other query params (scope, ids, kind) ride along with the redirect.
    const data = ["export", "import", "backup"].map((section) => ({
      source: "/data",
      has: [{ type: "query" as const, key: "tab", value: section }],
      destination: `/settings?tab=data&section=${section}`,
      permanent: false,
    }))
    return [
      { source: "/stats", destination: "/analytics", permanent: false },
      ...data,
      { source: "/data", destination: "/settings?tab=data", permanent: false },
    ]
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }]
  },
}

const staticExport: NextConfig = {
  output: "export",
  basePath: BASE_PATH,
  trailingSlash: true,
  images: { unoptimized: true },
}

/**
 * The preview popup that opens over the page on a soft navigation to /books/[id] is an intercepting route, which a static
 * export cannot serve (it needs the request). Its page file carries a `.modal.tsx` extension that only server builds
 * register; the export has the full page instead (the collection's own `?book=` popup still works there).
 */
const pageExtensions = ["tsx", "ts", "jsx", "js", ...(DEMO ? [] : ["modal.tsx"])]

const nextConfig: NextConfig = {
  pageExtensions,
  // Always defined, so the bundler can fold `process.env.NEXT_PUBLIC_DEMO === "1"` to false and drop the demo's code from other builds.
  env: { NEXT_PUBLIC_DEMO: DEMO ? "1" : "0", NEXT_PUBLIC_BASE_PATH: BASE_PATH },
  // Playwright runs its own dev server beside a developer's; separate build dirs keep them from fighting over `.next`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // The dev badge floats over the mobile bottom nav and swallows clicks in e2e runs.
  ...(process.env.E2E ? { devIndicators: false as const } : {}),
  // The static export reuses the server build's on-disk Turbopack cache, and a demo build then shipped stale CSS from it
  // (seen 2026-12-04: an edited `globals.css` value stayed old in `.next-demo` only). The demo builds rarely: build it cold.
  experimental: { turbopackFileSystemCacheForBuild: !DEMO },
  // PPR cannot be enabled in a static export; the export is fully static anyway.
  cacheComponents: !DEMO,
  partialPrefetching: !DEMO,
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  ...(DEMO ? staticExport : serverOnly),
}

export default nextConfig
