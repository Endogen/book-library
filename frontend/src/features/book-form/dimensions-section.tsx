"use client"

import { useId, useState } from "react"
import { Controller, useFormContext } from "react-hook-form"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useLengthUnit } from "@/hooks/use-length-unit"
import { LENGTH_UNITS, formatDimensions, lengthProblem, lengthText, parseLengthMm, type LengthUnit } from "@/lib/dimensions"
import { cn } from "@/lib/utils"
import { FieldGroup, FieldShell } from "./fields"
import type { BookFormValues } from "./model"

type AxisName = "height_mm" | "width_mm" | "thickness_mm"
const AXES: readonly { name: AxisName; label: string }[] = [
  { name: "height_mm", label: "Height" },
  { name: "width_mm", label: "Width" },
  { name: "thickness_mm", label: "Thickness" },
]

/** Typical shelf sizes in mm, to fill in the form without a tape measure. */
export const DIMENSION_PRESETS = [
  { id: "paperback", label: "Paperback", height_mm: "198", width_mm: "129", thickness_mm: "25" },
  { id: "hardcover", label: "Hardcover", height_mm: "235", width_mm: "156", thickness_mm: "35" },
  { id: "pocket", label: "Pocket", height_mm: "178", width_mm: "110", thickness_mm: "20" },
  { id: "large", label: "Large format", height_mm: "280", width_mm: "215", thickness_mm: "30" },
] as const

/** What the form stores for typed text: millimetres, blank, or the raw text when it is not a number (the schema then flags it). */
function toStored(text: string, unit: LengthUnit): string {
  const mm = parseLengthMm(text, unit)
  if (mm !== null) return String(mm)
  return text.trim() === "" ? "" : text
}

const toText = (stored: string, unit: LengthUnit): string => {
  const mm = stored.trim() === "" ? Number.NaN : Number(stored.replace(",", "."))
  return Number.isFinite(mm) ? lengthText(mm, unit) : stored
}

interface Shown {
  text: string
  /** The stored millimetre string and the unit this text was made for: a change in either is news from outside. */
  stored: string
  unit: LengthUnit
}

/**
 * The text of one size input. The form stores millimetres; the person types in `unit`. The typed text is kept as typed
 * (so "19." survives) and is only rebuilt from the stored value when that changed from outside (preset, draft, reset)
 * or the unit was switched.
 */
function useShownText(stored: string, unit: LengthUnit): [string, (text: string) => string] {
  const [shown, setShown] = useState<Shown>(() => ({ text: toText(stored, unit), stored, unit }))
  if (shown.stored !== stored || shown.unit !== unit) setShown({ text: toText(stored, unit), stored, unit })
  const type = (text: string): string => {
    const next = toStored(text, unit)
    setShown({ text, stored: next, unit })
    return next
  }
  return [shown.text, type]
}

function SizeInput({ name, label, unit }: { name: AxisName; label: string; unit: LengthUnit }) {
  const { control } = useFormContext<BookFormValues>()
  const id = useId()
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => <SizeBox id={id} name={name} label={label} unit={unit} stored={field.value} onStored={field.onChange} onBlur={field.onBlur} inputRef={field.ref} />}
    />
  )
}

interface SizeBoxProps {
  id: string
  name: AxisName
  label: string
  unit: LengthUnit
  stored: string
  onStored: (stored: string) => void
  onBlur: () => void
  inputRef: (el: HTMLInputElement | null) => void
}

function SizeBox({ id, name, label, unit, stored, onStored, onBlur, inputRef }: SizeBoxProps) {
  const { formState } = useFormContext<BookFormValues>()
  const [text, type] = useShownText(stored, unit)
  const invalid = !!formState.errors[name]
  return (
    <FieldShell name={name} label={`${label} (${unit})`} htmlFor={id} errorId={`${id}-note`} message={lengthProblem(text, unit) ?? undefined}>
      <Input
        id={id}
        ref={inputRef}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid ? `${id}-note` : undefined}
        className="touch:h-12"
        onChange={(e) => onStored(type(e.target.value))}
        onBlur={onBlur}
      />
    </FieldShell>
  )
}

function UnitSwitch({ unit, onChange }: { unit: LengthUnit; onChange: (unit: LengthUnit) => void }) {
  return (
    <div role="radiogroup" aria-label="Unit" className="inline-flex border border-input" data-testid="length-unit">
      {LENGTH_UNITS.map((u) => (
        <button
          key={u}
          type="button"
          role="radio"
          aria-checked={u === unit}
          onClick={() => onChange(u)}
          className={cn("min-w-11 px-3 py-1.5 text-sm font-medium transition-colors touch:min-h-11", u === unit ? "bg-primary text-primary-foreground" : "bg-paper-raised text-muted-foreground hover:text-foreground")}
        >
          {u}
        </button>
      ))}
    </div>
  )
}

export function DimensionsSection() {
  const { setValue } = useFormContext<BookFormValues>()
  const [unit, setUnit] = useLengthUnit()
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">The shelf view draws each book at its real size. Pick a preset or measure your copy.</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Measured height × width × spine thickness</p>
        <UnitSwitch unit={unit} onChange={setUnit} />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Size presets">
        {DIMENSION_PRESETS.map((p) => (
          <Button
            key={p.id}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              for (const { name } of AXES) setValue(name, p[name], { shouldDirty: true, shouldValidate: true })
            }}
          >
            {p.label}
            <span className="numeric text-xs text-muted-foreground">{formatDimensions({ height_mm: Number(p.height_mm), width_mm: Number(p.width_mm), thickness_mm: Number(p.thickness_mm) }, unit)}</span>
          </Button>
        ))}
      </div>
      <FieldGroup columns={3}>
        {AXES.map((axis) => (
          <SizeInput key={axis.name} name={axis.name} label={axis.label} unit={unit} />
        ))}
      </FieldGroup>
    </div>
  )
}
