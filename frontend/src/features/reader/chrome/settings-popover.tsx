"use client"

import { Minus, Plus, RotateCcw, Type } from "lucide-react"
import type { Dispatch } from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import { FAMILY_IDS, FAMILY_LABEL, FONT_SIZE, LINE_HEIGHT, THEMES, THEME_IDS, type PrefsAction, type ReaderPrefs } from "../engine/prefs"
import { ChromeButton } from "./chrome-button"

function Stepper({ label, value, onMinus, onPlus, minusDisabled, plusDisabled }: { label: string; value: string; onMinus: () => void; onPlus: () => void; minusDisabled: boolean; plusDisabled: boolean }) {
  const btn = "inline-grid h-10 w-11 place-items-center border border-border bg-card transition-colors hover:bg-accent disabled:opacity-40 touch:h-11"
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="eyebrow">{label}</span>
      <div className="flex items-center">
        <button type="button" className={btn} aria-label={`Decrease ${label.toLowerCase()}`} onClick={onMinus} disabled={minusDisabled}>
          <Minus className="size-4" aria-hidden="true" />
        </button>
        <output className="numeric grid h-10 min-w-14 place-items-center border-y border-border text-sm touch:h-11" aria-label={`${label} ${value}`}>
          {value}
        </output>
        <button type="button" className={btn} aria-label={`Increase ${label.toLowerCase()}`} onClick={onPlus} disabled={plusDisabled}>
          <Plus className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

/** Text size, typeface, line spacing and the reading theme. */
export function SettingsPopover({ prefs, dispatch }: { prefs: ReaderPrefs; dispatch: Dispatch<PrefsAction> }) {
  return (
    <Popover>
      <PopoverTrigger render={<ChromeButton label="Text and theme" />}>
        <Type aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-4 p-4">
        <Stepper
          label="Text size"
          value={`${prefs.fontSize}px`}
          onMinus={() => dispatch({ type: "fontSize", delta: -1 })}
          onPlus={() => dispatch({ type: "fontSize", delta: 1 })}
          minusDisabled={prefs.fontSize <= FONT_SIZE.min}
          plusDisabled={prefs.fontSize >= FONT_SIZE.max}
        />
        <Stepper
          label="Spacing"
          value={prefs.lineHeight.toFixed(1)}
          onMinus={() => dispatch({ type: "lineHeight", delta: -1 })}
          onPlus={() => dispatch({ type: "lineHeight", delta: 1 })}
          minusDisabled={prefs.lineHeight <= LINE_HEIGHT.min}
          plusDisabled={prefs.lineHeight >= LINE_HEIGHT.max}
        />
        <fieldset>
          <legend className="eyebrow mb-2">Typeface</legend>
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Typeface">
            {FAMILY_IDS.map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={prefs.family === id}
                onClick={() => dispatch({ type: "family", value: id })}
                className={cn(
                  "h-10 border text-sm transition-colors touch:h-11",
                  prefs.family === id ? "border-brass bg-accent font-medium text-accent-foreground" : "border-border bg-card hover:bg-accent",
                  id === "serif" && "font-display",
                )}
              >
                {FAMILY_LABEL[id]}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="eyebrow mb-2">Theme</legend>
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Theme">
            {THEME_IDS.map((id) => {
              const t = THEMES[id]
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={prefs.theme === id}
                  onClick={() => dispatch({ type: "theme", value: id })}
                  className={cn("flex h-14 flex-col items-center justify-center gap-0.5 border text-xs transition-colors touch:h-14", prefs.theme === id ? "border-brass ring-1 ring-brass" : "border-border hover:border-rule-strong")}
                  style={{ backgroundColor: t.page, color: t.ink }}
                >
                  <span className="font-display text-lg leading-none">Aa</span>
                  {t.label}
                </button>
              )
            })}
          </div>
        </fieldset>
        <button type="button" onClick={() => dispatch({ type: "reset" })} className="inline-flex h-9 items-center gap-2 self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline touch:h-11">
          <RotateCcw className="size-3.5" aria-hidden="true" /> Reset typography
        </button>
      </PopoverContent>
    </Popover>
  )
}
