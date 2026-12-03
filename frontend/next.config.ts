import type { NextConfig } from "next"

/** Where /api/* and /mcp/* are proxied to. Server-side only. */
const BACKEND = (process.env.BOOKLIB_BACKEND_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "")

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  // Camera is needed for barcode scanning / cover photos; everything else stays off.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
]

const nextConfig: NextConfig = {
  // Playwright runs its own dev server beside a developer's; separate build dirs keep them from fighting over `.next`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // The dev badge floats over the mobile bottom nav and swallows clicks in e2e runs.
  ...(process.env.E2E ? { devIndicators: false as const } : {}),
  cacheComponents: true,
  partialPrefetching: true,
  // The backend serves /mcp/ with a trailing slash; do not let Next strip it.
  skipTrailingSlashRedirect: true,
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    // Covers are served (and thumbnailed) by the backend image route; next/image may also wrap them.
    localPatterns: [{ pathname: "/api/v1/images/**" }, { pathname: "/**" }],
    formats: ["image/avif", "image/webp"],
  },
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

export default nextConfig
