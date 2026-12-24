import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SaleReturnSheet } from '@/components/sales/sale-return-sheet'
import { render } from './helpers/render'

const sale = vi.hoisted(() => ({ current: null as unknown }))
const drawers = vi.hoisted(() => ({ items: [{ id: 'cs1' }] as unknown[] }))
const create = vi.hoisted(() => vi.fn())
const refetch = vi.hoisted(() => vi.fn())
vi.mock('@repo/api-client/hooks', () => ({
  useGetSale: () => ({
    data: { data: sale.current },
    isPending: false,
    isError: false,
    refetch,
  }),
  useListCashSessions: () => ({ data: { data: { items: drawers.items } } }),
  useCreateSaleReturn: () => ({ mutateAsync: create, isPending: false }),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const item = (over = {}) => ({
  id: 'i1',
  description: 'Camiseta',
  unit: 'UNIT',
  quantityMilli: 3000,
  returnedQuantityMilli: 1000,
  totalCents: 9000,
  ...over,
})

const makeSale = (over = {}) => ({
  id: 's1',
  code: 'C1-000010',
  status: 'COMPLETED',
  items: [item()],
  payments: [{ id: 'p1', method: 'CASH', amountCents: 9000 }],
  returns: [],
  ...over,
})

const refused = (status: number, data: Record<string, unknown>) => ({
  response: { status, data },
})

async function open() {
  await render(<SaleReturnSheet saleId="s1" open onClose={vi.fn()} />)
}
const quantity = () =>
  screen.getByLabelText('Quantidade a devolver de Camiseta')
const reason = () => screen.getByLabelText('Motivo da devolução')
const submit = () =>
  screen.getByRole('button', { name: /Registrar devolução/i })

async function fillValid() {
  await userEvent.type(quantity(), '1')
  await userEvent.type(reason(), 'Tamanho errado')
}

describe('SaleReturnSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sale.current = makeSale()
    drawers.items = [{ id: 'cs1' }]
  })

  it('limits the quantity to what is left', async () => {
    await open()
    await userEvent.type(quantity(), '3')
    expect(
      await screen.findByText(/passa do que ainda pode voltar/),
    ).toBeVisible()
    await userEvent.type(reason(), 'x')
    expect(submit()).toBeDisabled()
  })

  it('needs a reason', async () => {
    await open()
    await userEvent.type(quantity(), '1')
    expect(submit()).toBeDisabled()
  })

  it('offers cash only with an open drawer', async () => {
    drawers.items = []
    sale.current = makeSale({
      payments: [{ id: 'p1', method: 'PIX', amountCents: 9000 }],
    })
    await open()
    expect(screen.queryByLabelText('Dinheiro')).toBeNull()
    expect(screen.getByLabelText(/Pix/)).toBeChecked()
  })

  it('sends one request key per open form, with restock on by default', async () => {
    create.mockRejectedValueOnce(refused(500, {}))
    create.mockResolvedValueOnce({
      data: { totalCents: 3000, handledBy: 'CASH_DRAWER' },
    })
    await open()
    await fillValid()
    await userEvent.click(submit())
    await screen.findByTestId('return-error')
    await userEvent.click(submit())
    await screen.findByTestId('return-summary')
    const [first, second] = create.mock.calls.map(call => call[0].data)
    expect(first.clientRequestId).toBe(second.clientRequestId)
    expect(first).toMatchObject({
      refundMethod: 'CASH',
      reason: 'Tamanho errado',
      items: [{ saleItemId: 'i1', quantityMilli: 1000, restock: true }],
    })
  })

  it('warns to refund by hand when the server says MANUAL', async () => {
    sale.current = makeSale({
      payments: [{ id: 'p1', method: 'PIX', amountCents: 9000 }],
    })
    create.mockResolvedValue({
      data: { totalCents: 3000, handledBy: 'MANUAL' },
    })
    await open()
    await fillValid()
    await userEvent.click(submit())
    expect(await screen.findByTestId('return-manual')).toHaveTextContent(
      /Pix ou estorno/,
    )
  })

  it.each([
    [404, { code: 'not_found' }, /Venda não encontrada/],
    [409, { code: 'return_sale_not_completed' }, /Só uma venda concluída/],
    [409, { code: 'return_request_id_reused' }, /já foi registrada/],
    [409, { code: 'sale_no_session_for_refund' }, /Não há caixa aberto/],
    [422, { code: 'return_method_not_used' }, /não foi paga desse jeito/],
    [422, { code: 'return_item_not_found' }, /não faz parte desta venda/],
    [422, { code: 'return_exceeds_sold', remainingMilli: 2000 }, /2/],
    [
      429,
      { code: 'approval_rate_limited', retryAfterSeconds: 1800 },
      /Muitas tentativas/,
    ],
  ])('shows its own text for %i %j', async (status, data, text) => {
    create.mockRejectedValue(refused(status, data))
    await open()
    await fillValid()
    await userEvent.click(submit())
    expect(await screen.findByTestId('return-error')).toHaveTextContent(text)
    if (data.code === 'return_exceeds_sold') {
      await waitFor(() => expect(refetch).toHaveBeenCalled())
    }
  })

  it('says nothing is left to return', async () => {
    sale.current = makeSale({
      items: [item({ returnedQuantityMilli: 3000 })],
    })
    await open()
    expect(screen.queryByTestId('return-line-i1')).toBeNull()
    expect(
      screen.getByText(/Todos os itens desta venda já foram devolvidos/),
    ).toBeVisible()
  })
})
