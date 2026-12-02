"use client"

import { Plus, X } from "lucide-react"
import { useId, useState, type KeyboardEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select"
import { isGroup, type FilterCondition, type FilterGroup, type FilterNode, type FilterOp } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import {
  OP_LABELS,
  addConditionAt,
  addGroupAt,
  defaultCondition,
  opsFor,
  removeAt,
  setFieldAt,
  setOpAt,
  setValueAt,
  toggleGroupOpAt,
  valueArity,
  type FieldMeta,
  type NodePath,
} from "../model/filter-model"
import { useValueSuggestions } from "./value-suggestions"

export interface BuilderProps {
  group: FilterGroup
  fields: Map<string, FieldMeta>
  onChange: (group: FilterGroup) => void
}

const SELECT = "w-full touch:[&_select]:h-11 [&_select]:h-9"

/* ----------------------------------------------------------------- values */

interface ValueProps {
  field: FieldMeta | undefined
  condition: FilterCondition
  onChange: (value: unknown) => void
  label: string
}

function inputType(field: FieldMeta | undefined): "text" | "number" | "date" {
  if (field?.kind === "number" || field?.kind === "integer") return "number"
  return field?.kind === "date" ? "date" : "text"
}

const coerce = (field: FieldMeta | undefined, raw: string): unknown => (inputType(field) === "number" ? (raw === "" ? null : Number(raw)) : raw)
const show = (v: unknown) => (v === null || v === undefined ? "" : String(v))

function SingleValue({ field, condition, onChange, label }: ValueProps) {
  const list = useId()
  const suggestions = useValueSuggestions(field)
  if (field?.kind === "bool") {
    return (
      <NativeSelect className={SELECT} aria-label={label} value={String(condition.value ?? true)} onChange={(e) => onChange(e.target.value === "true")}>
        <NativeSelectOption value="true">Yes</NativeSelectOption>
        <NativeSelectOption value="false">No</NativeSelectOption>
      </NativeSelect>
    )
  }
  if (field?.kind === "enum" && field.values) {
    return (
      <NativeSelect className={SELECT} aria-label={label} value={show(condition.value)} onChange={(e) => onChange(e.target.value)}>
        <NativeSelectOption value="">Choose…</NativeSelectOption>
        {field.values.map((v) => (
          <NativeSelectOption key={v} value={v}>
            {v.replace(/_/g, " ")}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    )
  }
  return (
    <>
      <Input type={inputType(field)} aria-label={label} list={suggestions.length ? list : undefined} value={show(condition.value)} onChange={(e) => onChange(coerce(field, e.target.value))} className="h-9 touch:h-11" />
      {suggestions.length > 0 && (
        <datalist id={list}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </>
  )
}

function RangeValue({ field, condition, onChange, label }: ValueProps) {
  const [lo, hi] = Array.isArray(condition.value) ? condition.value : [null, null]
  const type = inputType(field)
  return (
    <div className="flex items-center gap-1.5">
      <Input type={type} aria-label={`${label}: from`} value={show(lo)} onChange={(e) => onChange([coerce(field, e.target.value), hi])} className="h-9 touch:h-11" />
      <span className="text-xs text-muted-foreground">and</span>
      <Input type={type} aria-label={`${label}: to`} value={show(hi)} onChange={(e) => onChange([lo, coerce(field, e.target.value)])} className="h-9 touch:h-11" />
    </div>
  )
}

function ManyValue({ field, condition, onChange, label }: ValueProps) {
  const [draft, setDraft] = useState("")
  const list = useId()
  const suggestions = useValueSuggestions(field)
  const values = Array.isArray(condition.value) ? condition.value : []
  const add = (raw: string) => {
    const value = coerce(field, raw.trim())
    if (value === null || value === "" || values.includes(value)) return
    onChange([...values, value])
    setDraft("")
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault()
      add(draft)
    } else if (e.key === "Backspace" && draft === "" && values.length) onChange(values.slice(0, -1))
  }
  const options = field?.values ?? suggestions
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1 border border-input bg-background px-1.5 py-1 focus-within:ring-2 focus-within:ring-ring/70">
      {values.map((v) => (
        <span key={String(v)} className="inline-flex items-center gap-1 bg-secondary px-1.5 py-0.5 text-xs">
          {String(v).replace(/_/g, " ")}
          <button type="button" aria-label={`Remove ${String(v)}`} onClick={() => onChange(values.filter((x) => x !== v))} className="grid size-4 place-items-center hover:text-oxblood touch:size-6">
            <X className="size-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        aria-label={`${label}: add value`}
        list={options.length ? list : undefined}
        value={draft}
        placeholder={values.length ? "" : "Type and press Enter"}
        type={inputType(field) === "number" ? "number" : "text"}
        onChange={(e) => {
          const v = e.target.value
          // Picking a datalist suggestion fires a change with the full value: commit it straight away.
          if (options.includes(v)) add(v)
          else setDraft(v)
        }}
        onKeyDown={onKey}
        onBlur={() => add(draft)}
        className="min-w-24 flex-1 bg-transparent text-sm outline-none touch:h-8"
      />
      {options.length > 0 && (
        <datalist id={list}>
          {options.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </div>
  )
}

function ValueEditor(props: ValueProps) {
  switch (valueArity(props.condition.op)) {
    case "none":
      return null
    case "range":
      return <RangeValue {...props} />
    case "many":
      return <ManyValue {...props} />
    default:
      return <SingleValue {...props} />
  }
}

/* ------------------------------------------------------------- one rule */

interface RuleProps extends BuilderProps {
  condition: FilterCondition
  path: NodePath
}

function FieldPicker({ fields, value, onChange, label }: { fields: Map<string, FieldMeta>; value: string; onChange: (key: string) => void; label: string }) {
  const all = [...fields.values()]
  return (
    <NativeSelect className={SELECT} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {!fields.has(value) && <NativeSelectOption value={value}>{value || "Choose a field…"}</NativeSelectOption>}
      <NativeSelectOptGroup label="Group-by fields">
        {all.filter((f) => f.groupable).map((f) => (
          <NativeSelectOption key={f.key} value={f.key}>
            {f.label}
          </NativeSelectOption>
        ))}
      </NativeSelectOptGroup>
      <NativeSelectOptGroup label="Other fields">
        {all.filter((f) => !f.groupable).map((f) => (
          <NativeSelectOption key={f.key} value={f.key}>
            {f.label}
          </NativeSelectOption>
        ))}
      </NativeSelectOptGroup>
    </NativeSelect>
  )
}

function Rule({ condition, path, group, fields, onChange }: RuleProps) {
  const field = fields.get(condition.field)
  const name = field?.label ?? (condition.field || "rule")
  return (
    <li className="grid gap-1.5 border border-border bg-card p-2 @md:grid-cols-[minmax(0,1fr)_minmax(0,9rem)_minmax(0,1.4fr)_auto] @md:items-start">
      <FieldPicker fields={fields} value={condition.field} label={`Rule ${path.join(".")} field`} onChange={(key) => fields.get(key) && onChange(setFieldAt(group, path, fields.get(key) as FieldMeta))} />
      <NativeSelect className={SELECT} aria-label={`${name}: operator`} value={condition.op} onChange={(e) => onChange(setOpAt(group, path, e.target.value as FilterOp))}>
        {(field ? opsFor(field) : [condition.op]).map((op) => (
          <NativeSelectOption key={op} value={op}>
            {OP_LABELS[op]}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <div className="min-w-0">
        <ValueEditor field={field} condition={condition} label={name} onChange={(value) => onChange(setValueAt(group, path, value))} />
      </div>
      <Button variant="ghost" size="icon-sm" aria-label={`Remove rule: ${name}`} onClick={() => onChange(removeAt(group, path))}>
        <X aria-hidden="true" />
      </Button>
    </li>
  )
}

/* ------------------------------------------------------------- one group */

interface GroupProps extends BuilderProps {
  node: FilterGroup
  path: NodePath
}

function GroupHeader({ node, path, group, onChange }: Pick<GroupProps, "node" | "path" | "group" | "onChange">) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">Match</span>
      <div role="group" aria-label="Combine rules with" className="inline-flex border border-input">
        {(["and", "or"] as const).map((op) => (
          <button
            key={op}
            type="button"
            aria-pressed={node.op === op}
            onClick={() => node.op !== op && onChange(toggleGroupOpAt(group, path))}
            className={cn("h-8 px-2.5 text-xs font-medium touch:h-10 touch:px-3", node.op === op ? "bg-primary text-primary-foreground" : "hover:bg-accent")}
          >
            {op === "and" ? "all" : "any"}
          </button>
        ))}
      </div>
      <span className="text-xs text-muted-foreground">of these</span>
      {path.length > 0 && (
        <Button variant="ghost" size="xs" className="ml-auto" onClick={() => onChange(removeAt(group, path))}>
          <X aria-hidden="true" /> Remove group
        </Button>
      )}
    </div>
  )
}

function Group({ node, path, group, fields, onChange }: GroupProps) {
  const firstField = [...fields.values()][0]
  return (
    <div className={cn("space-y-2", path.length > 0 && "border-l-2 border-brass/60 bg-muted/40 p-2")} role="group" aria-label={path.length ? `Nested group ${path.join(".")}` : "Filter rules"}>
      <GroupHeader node={node} path={path} group={group} onChange={onChange} />
      <ul className="space-y-2">
        {node.children.map((child: FilterNode, i) => {
          const childPath = [...path, i]
          return isGroup(child) ? (
            <li key={i}>
              <Group node={child} path={childPath} group={group} fields={fields} onChange={onChange} />
            </li>
          ) : (
            <Rule key={i} condition={child} path={childPath} group={group} fields={fields} onChange={onChange} />
          )
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={!firstField} onClick={() => onChange(addConditionAt(group, path, defaultCondition(fields.get("category") ?? firstField)))}>
          <Plus aria-hidden="true" /> Add rule
        </Button>
        {path.length < 2 && (
          <Button variant="ghost" size="sm" onClick={() => onChange(addGroupAt(group, path))}>
            <Plus aria-hidden="true" /> Add group
          </Button>
        )}
      </div>
    </div>
  )
}

/** Nested AND/OR rule builder over the catalog's fields. The tree it edits is the wire `FilterGroup`. */
export function RuleBuilder({ group, fields, onChange }: BuilderProps) {
  return (
    <div className="@container">
      <Group node={group} path={[]} group={group} fields={fields} onChange={onChange} />
    </div>
  )
}
