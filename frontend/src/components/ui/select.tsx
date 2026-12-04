"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"
import { cn } from "@/lib/utils"
import { CheckIcon, ChevronDownIcon } from "lucide-react"

/*
 * The app's one dropdown for choosing a value. It wears the same clothes as the "..." menus
 * (dropdown-menu.tsx): hairline-bordered popover, angular, brass check on the current item, the same
 * open/close motion. Never render a native <select>: the browser draws its list itself, in its own colours.
 * Use <Select options=... /> for the common case; the parts below it are for anything bespoke.
 */

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}
export interface SelectOptionGroup {
  label: string
  options: readonly SelectOption[]
}
export type SelectEntry = SelectOption | SelectOptionGroup

const isGroup = (entry: SelectEntry): entry is SelectOptionGroup => "options" in entry
const flatten = (entries: readonly SelectEntry[]): SelectOption[] => entries.flatMap((e) => (isGroup(e) ? [...e.options] : [e]))

const TRIGGER =
  "flex h-9 w-full min-w-0 items-center justify-between gap-2 border border-input bg-paper-raised px-2.5 text-sm whitespace-nowrap shadow-[inset_0_1px_2px_rgb(var(--shadow-rgb)/0.07)] transition-[border-color,box-shadow] outline-none select-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 data-popup-open:border-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/25 data-placeholder:text-muted-foreground touch:h-11 data-[size=sm]:h-8 touch:data-[size=sm]:h-11 dark:bg-sunken/60 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"

const POPUP =
  "relative isolate z-50 max-h-[min(var(--available-height),20rem)] min-w-(--anchor-width) max-w-(--available-width) origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg border border-border bg-popover text-popover-foreground shadow-lifted duration-100 outline-none data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fill-mode-forwards data-closed:overflow-hidden data-closed:fade-out-0 data-closed:zoom-out-95"

const ITEM =
  "relative flex w-full cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-highlighted:bg-accent data-highlighted:text-accent-foreground data-selected:font-medium data-disabled:pointer-events-none data-disabled:opacity-50 touch:min-h-11 touch:py-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"

const SelectRoot = SelectPrimitive.Root

function SelectTrigger({ className, size = "default", children, ...props }: SelectPrimitive.Trigger.Props & { size?: "sm" | "default" }) {
  return (
    <SelectPrimitive.Trigger data-slot="select-trigger" data-size={size} className={cn(TRIGGER, className)} {...props}>
      {children}
      <SelectPrimitive.Icon className="flex text-muted-foreground">
        <ChevronDownIcon aria-hidden="true" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
  return <SelectPrimitive.Value data-slot="select-value" className={cn("flex min-w-0 flex-1 items-center gap-1.5 truncate text-left", className)} {...props} />
}

function SelectContent({ className, children, side = "bottom", sideOffset = 4, align = "start", alignOffset = 0, ...props }: SelectPrimitive.Popup.Props & Pick<SelectPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset">) {
  return (
    <SelectPrimitive.Portal>
      {/* Hang below the trigger like the "..." menus do, never over it the way a native list does. */}
      <SelectPrimitive.Positioner side={side} sideOffset={sideOffset} align={align} alignOffset={alignOffset} alignItemWithTrigger={false} collisionPadding={8} className="isolate z-50 outline-none">
        <SelectPrimitive.Popup data-slot="select-content" className={cn(POPUP, className)} {...props}>
          <SelectPrimitive.List className="p-1">{children}</SelectPrimitive.List>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

function SelectGroup({ className, ...props }: SelectPrimitive.Group.Props) {
  return <SelectPrimitive.Group data-slot="select-group" className={cn("scroll-my-1", className)} {...props} />
}

function SelectLabel({ className, ...props }: SelectPrimitive.GroupLabel.Props) {
  return <SelectPrimitive.GroupLabel data-slot="select-label" className={cn("px-1.5 py-1 text-xs font-medium text-muted-foreground", className)} {...props} />
}

function SelectItem({ className, children, ...props }: SelectPrimitive.Item.Props) {
  return (
    <SelectPrimitive.Item data-slot="select-item" className={cn(ITEM, className)} {...props}>
      <SelectPrimitive.ItemText className="flex-1 truncate">{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator render={<span className="pointer-events-none absolute right-2 flex size-4 items-center justify-center text-brass-text" />}>
        <CheckIcon aria-hidden="true" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({ className, ...props }: SelectPrimitive.Separator.Props) {
  return <SelectPrimitive.Separator data-slot="select-separator" className={cn("pointer-events-none -mx-1 my-1 h-px bg-border", className)} {...props} />
}

function Entries({ entries }: { entries: readonly SelectEntry[] }) {
  return entries.map((entry) =>
    isGroup(entry) ? (
      <SelectGroup key={entry.label}>
        <SelectLabel>{entry.label}</SelectLabel>
        {entry.options.map((o) => (
          <Option key={o.value} option={o} />
        ))}
      </SelectGroup>
    ) : (
      <Option key={entry.value} option={entry} />
    ),
  )
}

function Option({ option }: { option: SelectOption }) {
  return (
    <SelectItem value={option.value} disabled={option.disabled}>
      {option.label}
    </SelectItem>
  )
}

export interface SelectProps extends Pick<React.ComponentProps<"button">, "id" | "title" | "onBlur" | "aria-label" | "aria-labelledby" | "aria-describedby"> {
  /** The chosen option's value. The empty string is a value like any other (give it an option, e.g. "Not set"). */
  value: string
  onValueChange: (value: string) => void
  options: readonly SelectEntry[]
  /** Shown, muted, while no option matches `value` (e.g. "Add a measure…"). */
  placeholder?: string
  /** Form field name: a hidden input carries the value for plain form posts. */
  name?: string
  disabled?: boolean
  required?: boolean
  invalid?: boolean
  size?: "sm" | "default"
  /** Sits inside the trigger before the text (an icon). */
  leading?: React.ReactNode
  /** Classes for the trigger (width, tone). */
  className?: string
  /** Classes for the popover. */
  contentClassName?: string
  triggerRef?: React.Ref<HTMLButtonElement>
}

/** A styled, accessible replacement for `<select>`: same value in, same value out. */
function Select({ value, onValueChange, options, placeholder, name, disabled, required, invalid, size, leading, className, contentClassName, triggerRef, ...aria }: SelectProps) {
  const items = React.useMemo(() => flatten(options), [options])
  const current = items.find((o) => o.value === value)
  return (
    <SelectRoot value={value} onValueChange={(v) => onValueChange(v ?? "")} items={items} name={name} disabled={disabled} required={required} id={aria.id}>
      <SelectTrigger ref={triggerRef} size={size} className={className} aria-invalid={invalid || undefined} data-placeholder={current ? undefined : ""} {...aria}>
        {leading}
        <SelectValue>{current?.label ?? placeholder}</SelectValue>
      </SelectTrigger>
      <SelectContent className={contentClassName}>
        <Entries entries={options} />
      </SelectContent>
    </SelectRoot>
  )
}

export { Select, SelectRoot, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue }
