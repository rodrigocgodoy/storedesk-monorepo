import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { QueuedReceipt } from '@/components/payment/queued-receipt'
import type { OutboxEntry } from '@/lib/outbox'
import { render } from './helpers/render'

const entry = {
  id: 'req-1',
  storeId: 's1',
  totalCents: 11000,
  changeCents: 1000,
  createdAt: '2026-12-24T12:00:00Z',
  state: 'pending',
  receipt: {
    items: [
      { description: 'Camiseta Preta M', unit: 'UNIT' },
      { description: 'Queijo', unit: 'KG' },
    ],
  },
  body: {
    code: 'CX1-000009',
    occurredAt: '2026-12-24T12:00:00Z',
    items: [
      {
        variantId: 'v1',
        quantityMilli: 2000,
        unitPriceCents: 5000,
        discountCents: 1000,
      },
      { variantId: 'v2', quantityMilli: 500, unitPriceCents: 4000 },
    ],
    orderDiscountCents: 1000,
    payments: [{ method: 'CASH', amountCents: 11000, tenderedCents: 12000 }],
  },
} as unknown as OutboxEntry

describe('QueuedReceipt', () => {
  it('shows the pending mark, the items and the local totals', async () => {
    render(<QueuedReceipt entry={entry} />)
    expect(await screen.findByRole('status')).toHaveTextContent(
      /Aguardando envio/i,
    )
    expect(screen.getByText('Camiseta Preta M')).toBeInTheDocument()
    expect(screen.getByText('Queijo')).toBeInTheDocument()
    expect(screen.getByText(/CX1-000009/)).toBeInTheDocument()
    expect(screen.getAllByText(/110,00/).length).toBeGreaterThan(0)
  })

  it('falls back when the entry has no item snapshot', async () => {
    render(<QueuedReceipt entry={{ ...entry, receipt: undefined }} />)
    expect(await screen.findAllByText('Item')).toHaveLength(2)
  })

  it('names the order discount apart from the item discount', async () => {
    // 120,00 of goods, 10,00 off one line and 10,00 off the whole sale.
    render(<QueuedReceipt entry={{ ...entry, totalCents: 10000 }} />)
    await screen.findByText('Camiseta Preta M')
    expect(screen.getByText('Descontos')).toBeInTheDocument()
    expect(screen.getByText('Desconto do pedido')).toBeInTheDocument()
  })
})
