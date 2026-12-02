import { Atkinson_Hyperlegible } from "next/font/google"

/** The "easy read" face (designed for low-vision and dyslexic readers). Loaded only on reader routes. */
export const atkinson = Atkinson_Hyperlegible({ variable: "--font-atkinson", weight: ["400", "700"], subsets: ["latin"], display: "swap", preload: false })
