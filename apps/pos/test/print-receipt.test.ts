import { printReceipt } from '@repo/ui/lib/print-receipt'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  document.body.innerHTML = ''
  document.head.querySelectorAll('style').forEach(node => {
    node.remove()
  })
  vi.restoreAllMocks()
})

describe('printReceipt', () => {
  it('sets the roll width with an explicit height and removes the rule after printing', () => {
    document.body.innerHTML = '<div class="receipt-sheet"></div>'
    const sheet = document.querySelector('.receipt-sheet') as HTMLElement
    Object.defineProperty(sheet, 'scrollHeight', { value: 378 }) // just over 100 mm at 96 dpi
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})

    printReceipt(58)

    expect(print).toHaveBeenCalledOnce()
    expect(document.head.textContent).toContain(
      '@page { size: 58mm 113mm; margin: 0 }',
    )
    expect(document.head.textContent).not.toContain('auto')

    window.dispatchEvent(new Event('afterprint'))
    expect(document.head.textContent).not.toContain('@page')
  })
})
