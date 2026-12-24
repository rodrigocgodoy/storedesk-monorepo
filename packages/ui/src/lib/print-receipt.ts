/** Widths of the paper rolls the receipt is laid out for, in millimetres. */
export const PAPER_WIDTHS = [80, 58] as const
export type PaperWidth = (typeof PAPER_WIDTHS)[number]

const STORAGE_KEY = 'storedesk:receipt-paper'

/** The roll this device prints on; 80 mm until someone picks another. */
export function readPaperWidth(): PaperWidth {
  try {
    const stored = Number(localStorage.getItem(STORAGE_KEY))
    return PAPER_WIDTHS.find(width => width === stored) ?? 80
  } catch {
    return 80
  }
}

export function savePaperWidth(width: PaperWidth) {
  try {
    localStorage.setItem(STORAGE_KEY, String(width))
  } catch {
    // Private mode: the choice just lasts until the page closes.
  }
}

/**
 * Prints the receipt on a roll of the given width. The page size cannot come
 * from a CSS variable, so a style rule is added for the time of the print.
 */
export function printReceipt(width: PaperWidth) {
  const style = document.createElement('style')
  style.textContent = `@page { size: ${width}mm auto; margin: 0 }`
  document.head.append(style)
  const cleanUp = () => {
    style.remove()
    window.removeEventListener('afterprint', cleanUp)
  }
  window.addEventListener('afterprint', cleanUp)
  window.print()
}
