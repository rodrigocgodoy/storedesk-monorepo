import * as React from 'react'

/**
 * Brings focus back to where the person was when a dialog closes.
 *
 * Radix returns focus to the dialog's trigger, and only to it. A dialog opened
 * from state (a function key, a button that is not its trigger, Enter in a
 * field) has none, so focus fell to the page and a keyboard user lost their
 * place. This remembers the element focused when the dialog mounted and puts
 * focus back on it, unless the dialog's own handler took over or focus already
 * went somewhere real.
 */
export function useRestoreFocus(
  onCloseAutoFocus?: (event: Event) => void,
): (event: Event) => void {
  const opener = React.useRef<HTMLElement | null>(null)
  if (opener.current === null && typeof document !== 'undefined') {
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== document.body) {
      opener.current = active
    }
  }
  return event => {
    onCloseAutoFocus?.(event)
    if (event.defaultPrevented) return
    const target = opener.current
    // Radix focuses the trigger right after this handler; look afterwards.
    queueMicrotask(() => {
      const active = document.activeElement
      if (target?.isConnected && (!active || active === document.body)) {
        target.focus()
      }
    })
  }
}
