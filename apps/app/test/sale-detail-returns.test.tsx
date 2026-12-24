import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { render } from './helpers/render'

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children }: { children: React.ReactNode }) => (
    <a href="/">{children}</a>
  ),
}))
vi.mock('@/components/sales/receipt-button', () => ({
  ReceiptButton: () => null,
}))
vi.mock('@/components/sales/sale-return-sheet', () => ({
  SaleReturnSheet: () => null,
}))
const sale = vi.hoisted(() => ({ current: {} as Record<string, unknown> }))
vi.mock('@repo/api-client/hooks', () => ({
  useGetSale: () => ({ data: { data: sale.current }, isError: false }),
}))

const base = {
  id: 's1',
  code: 'C1-000010',
  status: 'COMPLETED',
  occurredAt: '2026-12-24T12:00:00Z',
  cashierName: 'Ana',
  origin: 'ONLINE',
  itemDiscountCents: 0,
  orderDiscountCents: 0,
  subtotalCents: 9000,
  totalCents: 9000,
  changeCents: 0,
  payments: [],
  reviewReasons: [],
  hasStockConflict: false,
  items: [
    {
      id: 'i1',
      description: 'Camiseta',
      unit: 'UNIT',
      quantityMilli: 3000,
      returnedQuantityMilli: 1000,
      unitPriceCents: 3000,
      discountCents: 0,
      orderDiscountShareCents: 0,
      totalCents: 9000,
    },
  ],
  returns: [
    {
      id: 'r1',
      refundMethod: 'PIX',
      totalCents: 3000,
      reason: 'Tamanho errado',
      createdAt: '2026-12-24T13:00:00Z',
      items: [{ id: 'ri1', saleItemId: 'i1', quantityMilli: 1000 }],
    },
  ],
}

describe('sale detail with returns', () => {
  it('shows the returned quantity per item and the returns list', async () => {
    sale.current = base
    const { SalePage } = await import('@/routes/_app/sales/$saleId')
    await render(<SalePage saleId="s1" />)
    expect(screen.getByTestId('returned-i1')).toHaveTextContent('devolvido: 1')
    const list = screen.getByTestId('returns-list')
    expect(list).toHaveTextContent('Tamanho errado')
    expect(list).toHaveTextContent('Pix')
    expect(screen.getByRole('button', { name: 'Devolver itens' })).toBeVisible()
  })

  it('has no returns list or returned label when nothing came back', async () => {
    sale.current = {
      ...base,
      returns: [],
      items: [{ ...base.items[0], returnedQuantityMilli: 0 }],
    }
    const { SalePage } = await import('@/routes/_app/sales/$saleId')
    await render(<SalePage saleId="s1" />)
    expect(screen.queryByTestId('returns-list')).toBeNull()
    expect(screen.queryByTestId('returned-i1')).toBeNull()
  })

  it('does not offer a return on a cancelled sale', async () => {
    sale.current = { ...base, status: 'CANCELLED' }
    const { SalePage } = await import('@/routes/_app/sales/$saleId')
    await render(<SalePage saleId="s1" />)
    expect(screen.queryByRole('button', { name: 'Devolver itens' })).toBeNull()
  })
})
