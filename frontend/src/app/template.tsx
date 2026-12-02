"use client"

import { motion } from "motion/react"
import type { ReactNode } from "react"
import { useMotionPreset } from "@/lib/motion"

/**
 * Re-mounts on every navigation, giving each page a short lift-in. The App Router
 * unmounts the old page synchronously, so there is deliberately no exit animation
 * here (see README-ARCH "Motion"); intra-page swaps (views, filters) use AnimatePresence.
 */
export default function Template({ children }: { children: ReactNode }) {
  const variants = useMotionPreset("page")
  return (
    <motion.div variants={variants} initial="hidden" animate="show">
      {children}
    </motion.div>
  )
}
