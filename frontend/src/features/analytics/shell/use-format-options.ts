"use client"

import { useMemo } from "react"
import { useSettings } from "@/lib/api/hooks"
import type { Localization } from "../model/format"

/**
 * The owner's currency and locale (public site settings, so visitors read them too) for every analytics number and date.
 * Money measures are shown with this currency's symbol and are not converted. Settings fall back to the schema defaults
 * while they load, and the object only changes when the settings do, so it is safe in `useMemo` dependencies.
 */
export function useFormatOptions(): Localization {
  const settings = useSettings().data
  const currency = settings?.currency
  const locale = settings?.locale
  return useMemo(() => ({ currency, locale }), [currency, locale])
}
