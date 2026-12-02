/** Focuses a poster that may not be mounted yet (a virtualiser is still scrolling to it). */
export function focusPosterWhenMounted(id: string, attempts = 14) {
  const el = document.querySelector<HTMLElement>(`[data-poster][data-id="${CSS.escape(id)}"]`)
  if (el) el.focus({ preventScroll: true })
  else if (attempts > 0) requestAnimationFrame(() => focusPosterWhenMounted(id, attempts - 1))
}
