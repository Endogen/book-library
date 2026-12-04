import type { Metadata, Viewport } from "next"
import { Suspense, type ReactNode } from "react"
import { HydrationMark } from "@/components/hydration-mark"
import { BottomNav } from "@/components/shell/bottom-nav"
import { Brand } from "@/components/shell/brand"
import { TopBar } from "@/components/shell/top-bar"
import { AuthMenu } from "@/features/auth"
import { ViewSwitcher } from "@/features/collection"
import { fontVariables } from "./fonts"
import { Providers } from "./providers"
import { SITE_TITLE_TEMPLATE } from "./site-title"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: "Codex — a personal library", template: SITE_TITLE_TEMPLATE },
  description: "Codex is a private book collection: browse covers, shelves and ledgers, catalogue by barcode, read online.",
  applicationName: "Codex",
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4ecdc" },
    { media: "(prefers-color-scheme: dark)", color: "#16130f" },
  ],
}

/** Static header shown while the interactive one (search params, auth) streams in. */
function TopBarFallback() {
  return (
    <header className="safe-pt sticky top-0 z-40 border-b border-border bg-background/90">
      <div className="mx-auto flex h-14 max-w-[1680px] items-center px-4 sm:px-6 lg:px-8">
        <Brand />
      </div>
    </header>
  )
}

export default function RootLayout({ children, modal }: { children: ReactNode; modal: ReactNode }) {
  return (
    <html lang="en" className={`${fontVariables} h-full`} suppressHydrationWarning>
      <body className="flex min-h-full flex-col">
        <Providers>
          <a
            href="#main"
            className="sr-only z-50 bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
          >
            Skip to content
          </a>
          <Suspense fallback={<TopBarFallback />}>
            <TopBar
              authMenu={<AuthMenu />}
              viewSwitcher={<ViewSwitcher className="hidden xl:inline-flex" />}
              compactViewSwitcher={<ViewSwitcher className="w-full justify-between [&>button]:flex-1" />}
            />
            <HydrationMark part="topbar" />
          </Suspense>
          <main id="main" tabIndex={-1} className="flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] outline-none md:pb-0">
            {children}
          </main>
          {modal}
          <Suspense>
            <BottomNav />
            <HydrationMark part="bottomnav" />
          </Suspense>
        </Providers>
      </body>
    </html>
  )
}
