const NON_TEXT_INPUTS = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"])
const OWNS_KEYS = "textarea, select, [role=combobox], [role=listbox], [contenteditable]:not([contenteditable=false])"

/** True when a key press would type into the target (so page-level single-key shortcuts must stay out of its way). */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest(OWNS_KEYS)) return true
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type)
}
