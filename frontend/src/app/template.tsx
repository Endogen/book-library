import type { ReactNode } from "react"

/**
 * Re-mounts on every navigation, giving each page a short lift-in. Pure CSS (`animate-rise`) on purpose:
 * the server-rendered HTML is visible immediately (no opacity-0 flash before hydration) and the global
 * reduced-motion rule disables it. The App Router unmounts the old page synchronously, so there is no
 * exit animation here (see README-ARCH "Motion"); intra-page swaps (views, filters) use AnimatePresence.
 */
export default function Template({ children }: { children: ReactNode }) {
  return <div className="animate-rise">{children}</div>
}
