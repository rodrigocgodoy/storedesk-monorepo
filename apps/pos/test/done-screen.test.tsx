import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DoneScreen } from '@/components/payment/done-screen'
import { enqueueSale, type OutboxEntry } from '@/lib/outbox'
import { syncOutbox } from '@/lib/sync-outbox'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({
  createSale: vi.fn(),
  getSaleReceipt: vi.fn(),
}))
vi.mock('@repo/api-client/hooks', () => api)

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

  it('says the sale was sent and opens the final receipt', async () => {
    await enqueueSale({ ...entry, id: 'req-10', storeId: 's2' })
    api.createSale.mockResolvedValue({
      data: { id: 'sale-1', code: 'CX1-000002', hasStockConflict: false },
    })
    api.getSaleReceipt.mockReturnValue(new Promise(() => {}))
    await render(
      <DoneScreen
        sale={{
          id: 'req-10',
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
    expect(screen.getByText(/guardada neste aparelho/)).toBeInTheDocument()

    await act(() => syncOutbox('s2'))

    expect(screen.getByText(/^Venda enviada/)).toBeInTheDocument()
    expect(screen.queryByText(/guardada neste aparelho/)).toBeNull()
    expect(screen.getByText('Venda CX1-000002')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver recibo' }))
    await waitFor(() =>
      expect(api.getSaleReceipt.mock.calls[0]?.[0]).toBe('sale-1'),
    )
    expect(screen.queryByText(/Aguardando envio/)).toBeNull()
  })
})
