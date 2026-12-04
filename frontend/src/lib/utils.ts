import { createCn } from "cn/config"

/**
 * Class merging (clsx + tailwind-merge semantics) that knows the theme's own shadow names, so a later `shadow-none`
 * really replaces `shadow-paper` (unconfigured, both stay and the paper shadow wins). Import `cn` from here, never from
 * the "cn" package (ESLint enforces it).
 */
export const cn = createCn({ extend: { theme: { shadow: ["paper", "lifted", "float", "stack"] } } })
