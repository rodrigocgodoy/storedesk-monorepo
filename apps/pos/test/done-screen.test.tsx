import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DoneScreen } from '@/components/payment/done-screen'
import { enqueueSale, type OutboxEntry } from '@/lib/outbox'
import { render } from './helpers/render'

vi.mock('@repo/api-client/hooks', () => ({ getSaleReceipt: vi.fn() }))

const entry = {
  id: 'req-9',
  storeId: 's1',
  totalCents: 1990,
  changeCents: 0,
  createdAt: '2026-12-24T12:00:00Z',
  state: 'pending',
  receipt: { items: [{ description: 'Meia', unit: 'UNIT' }] },
  body: {
    code: 'CX1-000001',
    items: [{ variantId: 'v1', quantityMilli: 1000, unitPriceCents: 1990 }],
    payments: [{ method: 'CASH', amountCents: 1990 }],
  },
} as unknown as OutboxEntry

describe('DoneScreen', () => {
  it('shows the receipt of a queued sale from the done screen', async () => {
    await enqueueSale(entry)
    render(
      <DoneScreen
        sale={{
          id: 'req-9',
          code: 'CX1-000001',
          totalCents: 1990,
          changeCents: 0,
          hasStockConflict: false,
          replayed: false,
          queued: true,
        }}
        onNewSale={vi.fn()}
      />,
    )
    await userEvent.click(
      await screen.findByRole('button', { name: 'Ver recibo' }),
    )

    expect(await screen.findByText('Meia')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Aguardando envio')
    await waitFor(() =>
      expect(screen.getByRole('dialog')).toContainElement(
        document.activeElement as HTMLElement,
      ),
    )
  })
})
