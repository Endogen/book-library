"use client"

import { Plus, X } from "lucide-react"
import { useId, useRef, useState, type KeyboardEvent } from "react"
import { cn } from "@/lib/utils"
import { addChips, suggest } from "./chips"

interface ChipsInputProps {
  label: string
  value: string[]
  onChange: (value: string[]) => void
  /** Existing values (with counts) offered while typing; unknown text can still be created. */
  options?: { value: string; count?: number }[]
  placeholder?: string
  hint?: string
  inputId?: string
  inputMode?: "text" | "search"
  testId?: string
}

/** Multi-value input: chips, autocomplete from the collection's facets and create-on-type. */
export function ChipsInput({ label, value, onChange, options = [], placeholder, hint, inputId, inputMode = "text", testId }: ChipsInputProps) {
  const autoId = useId()
  const id = inputId ?? autoId
  const [text, setText] = useState("")
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const suggestions = open ? suggest(options, value, text) : []

  const commit = (raw: string) => {
    const next = addChips(value, raw)
    if (next.length !== value.length) onChange(next)
    setText("")
    setActive(0)
  }

  const move = (event: KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault()
    setOpen(true)
    const step = event.key === "ArrowDown" ? 1 : -1
    setActive((a) => (suggestions.length ? (a + step + suggestions.length) % suggestions.length : 0))
  }

  const accept = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !text.trim()) return
    event.preventDefault()
    commit(suggestions[active]?.value ?? text)
  }

  /** A comma ends the typed text as it stands; only Enter takes the highlighted suggestion. */
  const comma = (event: KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault()
    commit(text)
  }

  const handlers: Record<string, (event: KeyboardEvent<HTMLInputElement>) => void> = {
    ArrowDown: move,
    ArrowUp: move,
    Enter: accept,
    ",": comma,
    Backspace: () => text === "" && value.length > 0 && onChange(value.slice(0, -1)),
    Escape: () => setOpen(false),
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => handlers[event.key]?.(event)

  return (
    <div className="relative min-w-0 space-y-1.5" data-testid={testId}>
      <label htmlFor={id} className="text-[0.8125rem] font-medium">
        {label}
      </label>
      <div
        className="flex min-h-9 flex-wrap items-center gap-1.5 border border-input bg-paper-raised px-2 py-1.5 shadow-[inset_0_1px_2px_rgb(var(--shadow-rgb)/0.07)] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40 touch:min-h-12 dark:bg-sunken/60"
        onClick={() => inputRef.current?.focus()}
      >
        {value.map((chip) => (
          <span key={chip} className="chamfer chamfer-tr inline-flex items-center gap-1 bg-secondary py-1 pr-1 pl-2.5 text-sm [--chamfer:6px]">
            {chip}
            <button
              type="button"
              aria-label={`Remove ${chip}`}
              onClick={(e) => {
                e.stopPropagation()
                onChange(value.filter((v) => v !== chip))
              }}
              className="inline-flex size-6 items-center justify-center text-muted-foreground outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring touch:size-8"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          value={text}
          role="combobox"
          aria-expanded={suggestions.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={suggestions.length ? `${id}-opt-${active}` : undefined}
          inputMode={inputMode}
          enterKeyHint="done"
          autoComplete="off"
          placeholder={value.length === 0 ? placeholder : undefined}
          onChange={(e) => {
            const next = e.target.value
            if (/[,;\n]/.test(next)) return commit(next)
            setText(next)
            setOpen(true)
            setActive(0)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            // Keep what was typed: tapping Save straight after typing must not lose the last chip.
            commit(text)
            setOpen(false)
          }}
          onKeyDown={onKeyDown}
          className="min-w-24 flex-1 bg-transparent py-1 text-base outline-none placeholder:text-muted-foreground/80 md:text-sm"
        />
      </div>
      {suggestions.length > 0 && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="paper-drop absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-auto border border-rule-strong bg-popover"
        >
          {suggestions.map((s, i) => (
            <li
              key={`${s.create ? "new:" : ""}${s.value}`}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown (not click) so the input's blur does not close the list first.
              onMouseDown={(e) => {
                e.preventDefault()
                commit(s.value)
                inputRef.current?.focus()
              }}
              className={cn("flex min-h-10 cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm touch:min-h-12", i === active && "bg-accent")}
            >
              <span className="flex items-center gap-2">
                {s.create && <Plus className="size-3.5 text-brass-text" aria-hidden="true" />}
                {s.create ? <>Add &ldquo;{s.value}&rdquo;</> : s.value}
              </span>
              {s.count !== undefined && <span className="numeric text-xs text-muted-foreground">{s.count}</span>}
            </li>
          ))}
        </ul>
      )}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
