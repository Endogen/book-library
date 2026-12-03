"use client"

import { Moon, Monitor, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { useHydrated } from "@/hooks/use-hydrated"
import { ChoiceGroup, FieldGroup, type Choice } from "@/components/codex/FormBlocks"
import { usePrefs } from "./appearance-root"
import { setPrefs, type Prefs } from "./prefs"

type Theme = "system" | "light" | "dark"

const icon = (Icon: typeof Sun) => <Icon className="size-6 text-brass-text" aria-hidden="true" />

const THEMES: Choice<Theme>[] = [
  { value: "system", label: "System", hint: "Follow this device", glyph: icon(Monitor) },
  { value: "light", label: "Paper", hint: "Light, like a printed page", glyph: icon(Sun) },
  { value: "dark", label: "Reading room", hint: "Dark, for the evening", glyph: icon(Moon) },
]

const MOTION: Choice<Prefs["motion"]>[] = [
  { value: "system", label: "System", hint: "Respect the device setting" },
  { value: "reduce", label: "Reduce", hint: "No page turns or tilts" },
  { value: "full", label: "Full", hint: "Always animate" },
]

const DENSITY: Choice<Prefs["density"]>[] = [
  { value: "comfortable", label: "Comfortable", hint: "Roomy, easy to tap" },
  { value: "compact", label: "Compact", hint: "More on screen with a mouse or trackpad" },
]

/** Where the choices are stored: they belong to this browser, not to the library. */
function DeviceNote() {
  return <p className="text-xs text-muted-foreground">Saved in this browser only. Your other devices keep their own.</p>
}

export function AppearancePanel() {
  const { theme = "system", setTheme } = useTheme()
  const hydrated = useHydrated()
  const prefs = usePrefs()
  const current = (hydrated && ["system", "light", "dark"].includes(theme) ? theme : "system") as Theme
  return (
    <div className="grid grid-cols-1 gap-6">
      <FieldGroup title="Theme" description="Paper is warm and light; the reading room is dark with brass accents.">
        <ChoiceGroup name="theme" label="Theme" value={current} options={THEMES} onChange={setTheme} />
      </FieldGroup>
      <FieldGroup title="Motion" description="Page turns, hover tilts and transitions. System follows your device's reduce-motion setting.">
        <ChoiceGroup name="motion" label="Motion" value={prefs.motion} options={MOTION} onChange={(motion) => setPrefs({ motion })} />
      </FieldGroup>
      <FieldGroup title="Density" description="Compact scales the interface down slightly on desktop. Touch screens always keep large tap targets.">
        <ChoiceGroup name="density" label="Density" value={prefs.density} options={DENSITY} onChange={(density) => setPrefs({ density })} className="sm:grid-cols-2" />
      </FieldGroup>
      <DeviceNote />
    </div>
  )
}
