import { Fraunces, Geist, Geist_Mono } from "next/font/google"

/** UI sans. */
export const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" })

/** Monospace for ISBNs, barcodes and numbers in ledgers. */
export const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" })

/** Display serif for titles. Optical-size + softness axes give it the warm old-style look. */
export const display = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  axes: ["opsz", "SOFT"],
  display: "swap",
})

export const fontVariables = `${sans.variable} ${mono.variable} ${display.variable}`
