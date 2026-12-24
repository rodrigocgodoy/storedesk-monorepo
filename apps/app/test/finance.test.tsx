import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CardFees } from '@/components/finance/card-fees'
import { Entries } from '@/components/finance/entries'
import { render } from './helpers/render'

const settle = vi.fn()
const cancel = vi.fn()
const upsert = vi.fn()

const entry = {
  id: 'e1',
  direction: 'PAYABLE',
  status: 'OPEN',
  description: 'Aluguel',
  categoryId: 'c1',
  categoryName: 'Aluguel',
  supplierId: null,
  supplierName: null,
  amountCents: 250000,
  dueDate: '2026-12-10',
  overdue: true,
  paidAt: null,
  paidAmountCents: null,
  paymentMethod: null,
  notes: null,
}
const rule = {
  id: 'r1',
  method: 'CREDIT_CARD',
  installmentsFrom: 1,
  installmentsTo: 1,
  feeBasisPoints: 249,
  settlementDays: 30,
}
const ok = (data: unknown) => ({ data: { data }, isError: false })

vi.mock('@repo/api-client/hooks', () => ({
  useListFinancialEntries: () =>
    ok({ items: [entry], total: 1, amountCents: 250000 }),
  useListFinancialCategories: () => ok({ items: [] }),
  useListSuppliers: () => ok({ items: [] }),
  useCreateFinancialEntry: () => ({ mutateAsync: vi.fn() }),
  useUpdateFinancialEntry: () => ({ mutateAsync: vi.fn() }),
  useSettleFinancialEntry: () => ({ mutateAsync: settle, isPending: false }),
  useCancelFinancialEntry: () => ({ mutateAsync: cancel, isPending: false }),
  useListCardFeeRules: () => ok({ items: [rule] }),
  useUpsertCardFeeRule: () => ({ mutateAsync: upsert, isPending: false }),
  useDeleteCardFeeRule: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

beforeEach(() => vi.clearAllMocks())

describe('Entries', () => {
  it('pays an entry today without sending a date', async () => {
    settle.mockResolvedValue({})
    const user = userEvent.setup()
    await render(<Entries filters={{}} onFilters={vi.fn()} />)
    expect(screen.getByText('Vencida')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Marcar como paga' }))
    await user.click(
      screen.getByRole('button', { name: 'Confirmar pagamento' }),
    )

    await waitFor(() =>
      expect(settle).toHaveBeenCalledWith({
        entryId: 'e1',
        data: {
          paidAt: undefined,
          paidAmountCents: 250000,
          paymentMethod: undefined,
        },
      }),
    )
  })

  it('cancels only after a confirmation', async () => {
    cancel.mockResolvedValue({})
    const user = userEvent.setup()
    await render(<Entries filters={{}} onFilters={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(cancel).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole('button', { name: 'Cancelar lançamento' }),
    )

    await waitFor(() => expect(cancel).toHaveBeenCalledWith({ entryId: 'e1' }))
  })
})

describe('CardFees', () => {
  it('lets the manager read but not change', async () => {
    await render(<CardFees canEdit={false} />)
    expect(screen.getByText('2,49%')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('lets the owner save a fee in basis points', async () => {
    upsert.mockResolvedValue({})
    const user = userEvent.setup()
    await render(<CardFees canEdit />)

    await user.type(screen.getByLabelText('Taxa (%)'), '3,19')
    await user.type(screen.getByLabelText('Dias para cair'), '30')
    await user.click(screen.getByRole('button', { name: 'Salvar taxa' }))

    await waitFor(() =>
      expect(upsert).toHaveBeenCalledWith({
        data: {
          method: 'CREDIT_CARD',
          installmentsFrom: 1,
          installmentsTo: 1,
          feeBasisPoints: 319,
          settlementDays: 30,
        },
      }),
    )
  })
})
