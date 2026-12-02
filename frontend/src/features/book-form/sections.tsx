"use client"

import { ScanBarcode } from "lucide-react"
import { Controller, useFormContext } from "react-hook-form"
import { RatingStars } from "@/components/codex/RatingStars"
import { Button } from "@/components/ui/button"
import { useFacets } from "@/lib/api/hooks"
import { checkBarcode } from "@/lib/isbn"
import { formatCurrency } from "@/lib/format"
import type { Book } from "@/lib/api/schemas/book"
import { ChipsInput } from "./chips-input"
import { FieldGroup, SelectField, SwitchField, TextAreaField, TextField } from "./fields"
import type { BookFormValues } from "./model"

const BINDING_OPTIONS = [
  { value: "hardcover", label: "Hardcover" },
  { value: "paperback", label: "Paperback" },
  { value: "ebook", label: "E-book" },
  { value: "audiobook", label: "Audiobook" },
  { value: "other", label: "Other" },
]
const RARITY_OPTIONS = [
  { value: "common", label: "Common" },
  { value: "uncommon", label: "Uncommon" },
  { value: "rare", label: "Rare" },
  { value: "very_rare", label: "Very rare" },
  { value: "legendary", label: "Legendary" },
]
const CONDITION_OPTIONS = [
  { value: "mint", label: "Mint" },
  { value: "near_mint", label: "Near mint" },
  { value: "very_good", label: "Very good" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
  { value: "poor", label: "Poor" },
]
const STATUS_OPTIONS = [
  { value: "unread", label: "Unread" },
  { value: "reading", label: "Reading" },
  { value: "read", label: "Read" },
  { value: "abandoned", label: "Abandoned" },
]

/** Typical shelf sizes in mm, to drive the spine rendering without a tape measure. */
export const DIMENSION_PRESETS = [
  { id: "paperback", label: "Paperback", height_mm: "198", width_mm: "129", thickness_mm: "25" },
  { id: "hardcover", label: "Hardcover", height_mm: "235", width_mm: "156", thickness_mm: "35" },
  { id: "pocket", label: "Pocket", height_mm: "178", width_mm: "110", thickness_mm: "20" },
  { id: "large", label: "Large format", height_mm: "280", width_mm: "215", thickness_mm: "30" },
] as const

function ChipsField({ name, label, source, placeholder, hint }: { name: "authors" | "tags" | "categories"; label: string; source: "authors" | "tags" | "categories"; placeholder: string; hint?: string }) {
  const { control } = useFormContext<BookFormValues>()
  const { data } = useFacets()
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <ChipsInput label={label} value={field.value} onChange={field.onChange} options={data?.[source] ?? []} placeholder={placeholder} hint={hint} testId={`field-${name}`} />
      )}
    />
  )
}

function RatingField() {
  const { control } = useFormContext<BookFormValues>()
  return (
    <Controller
      control={control}
      name="rating"
      render={({ field }) => (
        <div className="space-y-1.5">
          <span className="text-[0.8125rem] font-medium">Your rating</span>
          <div className="flex items-center gap-3">
            <RatingStars value={field.value} size={26} onChange={(v) => field.onChange(v)} showNumber />
            {field.value !== null && (
              <Button type="button" variant="ghost" size="sm" onClick={() => field.onChange(null)}>
                Clear
              </Button>
            )}
          </div>
        </div>
      )}
    />
  )
}

export function GeneralSection({ onLookupBarcode }: { onLookupBarcode?: (code: string) => void }) {
  const { watch } = useFormContext<BookFormValues>()
  const barcode = watch("barcode")
  const check = checkBarcode(barcode)
  const lookup = onLookupBarcode && check.valid && check.code ? (
    <Button type="button" variant="secondary" className="shrink-0 touch:h-12" onClick={() => onLookupBarcode(check.code as string)}>
      <ScanBarcode aria-hidden="true" /> Look up
    </Button>
  ) : undefined
  return (
    <div className="space-y-6">
      <FieldGroup columns={1}>
        <TextField name="title" label="Title" required autoComplete="off" />
        <TextField name="subtitle" label="Subtitle" />
        <ChipsField name="authors" label="Authors" source="authors" placeholder="Type a name, press Enter" hint="Add several with Enter or a comma." />
      </FieldGroup>
      <FieldGroup>
        <TextField name="barcode" label="ISBN / barcode" inputMode="numeric" mono placeholder="978..." suffix={lookup} hint="Hyphens are fine. We store the 13-digit form." />
        <TextField name="page_count" label="Pages" inputMode="numeric" />
        <TextField name="publisher" label="Publisher" />
        <TextField name="published_date" label="Published" placeholder="YYYY or YYYY-MM-DD" inputMode="numeric" />
        <TextField name="language" label="Language" placeholder="en" maxLength={2} hint="Two-letter code: en, de, fr..." />
        <TextField name="edition" label="Edition" />
        <TextField name="series_name" label="Series" />
        <TextField name="series_index" label="Volume in series" inputMode="decimal" />
      </FieldGroup>
      <FieldGroup>
        <SelectField name="binding" label="Binding" options={BINDING_OPTIONS} empty="Not set" />
        <SelectField name="rarity" label="Rarity" options={RARITY_OPTIONS} empty="Not set" />
      </FieldGroup>
      <RatingField />
      <TextAreaField name="summary" label="Summary" rows={5} />
    </div>
  )
}

export function CollectorSection() {
  return (
    <div className="space-y-6">
      <FieldGroup>
        <ChipsField name="tags" label="Tags" source="tags" placeholder="Add a tag" />
        <ChipsField name="categories" label="Categories" source="categories" placeholder="Add a category" />
      </FieldGroup>
      <FieldGroup title="Condition and edition">
        <SelectField name="condition" label="Condition" options={CONDITION_OPTIONS} empty="Not set" />
        <div className="grid gap-3 sm:grid-cols-1">
          <SwitchField name="is_signed" label="Signed" />
          <SwitchField name="is_first_edition" label="First edition" />
        </div>
      </FieldGroup>
      <FieldGroup title="Purchase" columns={3}>
        <TextField name="buy_price" label="Price paid" inputMode="decimal" />
        <TextField name="buy_currency" label="Currency" placeholder="EUR" maxLength={3} />
        <TextField name="buy_date" label="Bought on" type="date" />
        <TextField name="bought_at" label="Bought where" className="sm:col-span-3" />
      </FieldGroup>
      <FieldGroup title="Reading" columns={3}>
        <SelectField name="read_status" label="Reading status" options={STATUS_OPTIONS} />
        <TextField name="started_date" label="Started" type="date" />
        <TextField name="read_date" label="Finished" type="date" />
      </FieldGroup>
      <FieldGroup title="Whereabouts">
        <TextField name="location" label="Shelf or location" />
        <TextField name="lent_to" label="Lent to" />
      </FieldGroup>
      <TextAreaField name="notes" label="Notes" rows={4} />
    </div>
  )
}

/** Live price data is fetched from providers; shown read-only here. */
export function LiveSection({ book }: { book?: Book }) {
  if (!book || book.live_price === null) {
    return (
      <p className="text-sm text-muted-foreground">
        {book ? "No live price yet. Refresh it from the book page." : "Prices are looked up automatically once the book has a barcode and is saved."}
      </p>
    )
  }
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
      <div>
        <dt className="eyebrow">Live price</dt>
        <dd className="numeric text-lg">{formatCurrency(book.live_price, book.live_currency)}</dd>
      </div>
      <div>
        <dt className="eyebrow">Availability</dt>
        <dd>{book.live_availability?.replace("_", " ") ?? "Unknown"}</dd>
      </div>
      <div>
        <dt className="eyebrow">Source</dt>
        <dd>{book.live_source ?? "Unknown"}</dd>
      </div>
      <div>
        <dt className="eyebrow">Checked</dt>
        <dd>{book.live_checked_at ? new Date(book.live_checked_at).toLocaleDateString() : "Never"}</dd>
      </div>
    </dl>
  )
}

export function DimensionsSection() {
  const { setValue } = useFormContext<BookFormValues>()
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">The shelf view draws each spine from these measurements. Pick a preset or measure your copy.</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Size presets">
        {DIMENSION_PRESETS.map((p) => (
          <Button
            key={p.id}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              for (const k of ["height_mm", "width_mm", "thickness_mm"] as const) setValue(k, p[k], { shouldDirty: true, shouldValidate: true })
            }}
          >
            {p.label}
            <span className="numeric text-xs text-muted-foreground">
              {p.height_mm} x {p.width_mm} x {p.thickness_mm}
            </span>
          </Button>
        ))}
      </div>
      <FieldGroup columns={3}>
        <TextField name="height_mm" label="Height (mm)" inputMode="decimal" />
        <TextField name="width_mm" label="Width (mm)" inputMode="decimal" />
        <TextField name="thickness_mm" label="Thickness (mm)" inputMode="decimal" />
      </FieldGroup>
    </div>
  )
}
