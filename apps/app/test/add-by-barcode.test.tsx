import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddByBarcode } from '@/components/catalog/add-by-barcode'
import { VariantGrid } from '@/components/catalog/variant-grid'
import { findBarcodeOwner } from '@/lib/barcode'
import { emptyRow } from '@/lib/variant-grid'
import { render } from './helpers/render'
import { navigation } from './helpers/router'

vi.mock('@tanstack/react-router', async () =>
  (await import('./helpers/router')).routerMock(),
)
vi.mock('@/lib/barcode', () => ({ findBarcodeOwner: vi.fn() }))

const scan = (code: string) =>
  userEvent.type(
    screen.getByLabelText('Cadastrar por código de barras'),
    `${code}{Enter}`,
  )

beforeEach(() => vi.clearAllMocks())

describe('AddByBarcode', () => {
  it('opens the product that already has the code', async () => {
    vi.mocked(findBarcodeOwner).mockResolvedValue({
      productId: 'p1',
      variantId: 'v1',
      productName: 'Caneca',
    })
    await render(<AddByBarcode />)
    await scan('7891234567895')
    expect(navigation.navigate).toHaveBeenCalledWith({
      to: '/products/$productId',
      params: { productId: 'p1' },
    })
  })

  it('opens a new product with an unknown code filled in', async () => {
    vi.mocked(findBarcodeOwner).mockResolvedValue(null)
    await render(<AddByBarcode />)
    await scan('7891234567895')
    expect(navigation.navigate).toHaveBeenCalledWith({
      to: '/products/new',
      search: { barcode: '7891234567895' },
    })
  })
})

describe('barcode field of the variant grid', () => {
  it('takes a scan without submitting the form around it', async () => {
    const onSubmit = vi.fn()
    const onBarcodeCommit = vi.fn()
    function Form() {
      const [rows, setRows] = useState([emptyRow()])
      return (
        <form onSubmit={onSubmit}>
          <VariantGrid
            rows={rows}
            onChange={setRows}
            onBarcodeCommit={onBarcodeCommit}
            productName="Caneca"
            priceCents={null}
            costCents={null}
            unit="UNIT"
          />
          <button type="submit">save</button>
        </form>
      )
    }
    await render(<Form />)
    await userEvent.type(
      screen.getByLabelText(/^Código de barras/),
      '7891234567895{Enter}',
    )
    expect(onSubmit).not.toHaveBeenCalled()
    expect(onBarcodeCommit).toHaveBeenCalledWith(
      expect.objectContaining({ barcodes: '7891234567895' }),
    )
  })
})
