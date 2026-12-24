import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionSales } from '@/components/sales/session-sales'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({ listSales: vi.fn(), cancelSale: vi.fn() }))
vi.mock('@repo/api-client/hooks', () => api)
const role = vi.hoisted(() => ({ canManage: false }))
vi.mock('@/hooks/use-role', () => ({
  useRole: () => ({ role: 'cashier', canManage: role.canManage }),
}))

const sale = {
  id: 'sale-1',
  code: 'CX1-000001',
  status: 'COMPLETED',
  occurredAt: '2026-12-24T12:00:00Z',
  totalCents: 5990,
  hasStockConflict: false,
}

const problem = (status: number, data: Record<string, unknown>) =>
  Object.assign(new Error('x'), { response: { status, data } })

async function startCancel() {
  render(
    <SessionSales sessionId="s1" storeId="st" open onOpenChange={() => {}} />,
  )
  const row = await screen.findByTestId('sale-CX1-000001')
  await userEvent.click(
    within(row).getByRole('button', { name: 'Cancelar venda' }),
  )
  await userEvent.type(
    screen.getByLabelText('Motivo do cancelamento'),
    'Cliente desistiu',
  )
  await userEvent.click(
    screen.getByRole('button', { name: 'Cancelar esta venda' }),
  )
}

describe('SessionSales', () => {
  beforeEach(() => {
    api.listSales.mockReset().mockResolvedValue({ data: { items: [sale] } })
    api.cancelSale.mockReset()
    role.canManage = false
  })

  it('cashier cancel asks for a PIN and resends the same reason with it', async () => {
    api.cancelSale
      .mockRejectedValueOnce(
        problem(403, { code: 'approval_required', reason: 'cancel' }),
      )
      .mockResolvedValueOnce({
        data: {
          refunds: [
            { method: 'CASH', amountCents: 5990, handledBy: 'CASH_DRAWER' },
          ],
        },
      })
    await startCancel()
    await userEvent.type(await screen.findByLabelText('PIN do gerente'), '1234')
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar' }))
    await waitFor(() => expect(api.cancelSale).toHaveBeenCalledTimes(2))
    expect(api.cancelSale).toHaveBeenNthCalledWith(1, 'sale-1', {
      reason: 'Cliente desistiu',
    })
    expect(api.cancelSale).toHaveBeenNthCalledWith(2, 'sale-1', {
      reason: 'Cliente desistiu',
      approval: { pin: '1234' },
    })
    expect(await screen.findByTestId('refunds')).toHaveTextContent(/gaveta/)
  })

  it('shows manual refunds as such', async () => {
    role.canManage = true
    api.cancelSale.mockResolvedValue({
      data: {
        refunds: [{ method: 'PIX', amountCents: 5990, handledBy: 'MANUAL' }],
      },
    })
    await startCancel()
    expect(await screen.findByTestId('refunds')).toHaveTextContent(/à mão/)
  })

  it('explains an already cancelled sale', async () => {
    api.cancelSale.mockRejectedValue(
      problem(409, { code: 'sale_already_cancelled' }),
    )
    await startCancel()
    expect(
      await screen.findByText('Esta venda já foi cancelada.'),
    ).toBeInTheDocument()
  })
})
