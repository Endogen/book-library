const NON_TEXT_INPUTS = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"])
const OWNS_KEYS = "textarea, select, [role=combobox], [role=listbox], [contenteditable]:not([contenteditable=false])"

/** True when a key press would type into the target (so page-level single-key shortcuts must stay out of its way). */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest(OWNS_KEYS)) return true
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type)
}

/** Controls that move with the arrow keys themselves: every input (radios, ranges, checkboxes) and ARIA sliders. */
const OWNS_ARROWS = "input, [role=slider]"

/**
 * True when the target handles arrow keys (and Space) on its own, so page-level arrow navigation must leave them
 * alone: anything you type into, plus every input and slider.
 */
export function ownsArrowKeys(target: EventTarget | null): boolean {
  return isTypingTarget(target) || (target instanceof Element && target.closest(OWNS_ARROWS) !== null)
}
