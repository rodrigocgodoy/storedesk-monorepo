import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ReturnDialog } from '@/components/sales/return-dialog'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({
  getSale: vi.fn(),
  createSaleReturn: vi.fn(),
  getSaleReceipt: vi.fn(),
}))
vi.mock('@repo/api-client/hooks', () => api)
const env = vi.hoisted(() => ({ canManage: false, connected: true }))
vi.mock('@/hooks/use-role', () => ({
  useRole: () => ({
    role: env.canManage ? 'manager' : 'cashier',
    canManage: env.canManage,
  }),
}))
vi.mock('@/hooks/use-online-status', () => ({
  useConnected: () => env.connected,
  useOnlineStatus: () => env.connected,
}))

const item = (over: Record<string, unknown> = {}) => ({
  id: 'i1',
  description: 'Camiseta',
  unit: 'UNIT',
  quantityMilli: 3000,
  returnedQuantityMilli: 1000,
  totalCents: 9000,
  ...over,
})

const sale = (over: Record<string, unknown> = {}) => ({
  id: 'sale-1',
  code: 'C1-000007',
  status: 'COMPLETED',
  items: [item()],
  payments: [{ id: 'p', method: 'CASH', amountCents: 9000 }],
  returns: [],
  ...over,
})

const saved = (over: Record<string, unknown> = {}) => ({
  data: {
    id: 'r1',
    saleId: 'sale-1',
    refundMethod: 'CASH',
    totalCents: 3000,
    reason: 'Tamanho errado',
    createdAt: '2026-12-24T15:00:00Z',
    items: [
      {
        id: 'ri',
        saleItemId: 'i1',
        quantityMilli: 1000,
        amountCents: 3000,
        restock: true,
      },
    ],
    handledBy: 'CASH_DRAWER',
    ...over,
  },
})

const problem = (status: number, data: Record<string, unknown>) =>
  Object.assign(new Error('x'), { response: { status, data } })

async function open(drawerOpen = true) {
  await render(
    <ReturnDialog saleId="sale-1" drawerOpen={drawerOpen} onClose={() => {}} />,
  )
  await screen.findByText('Restam 2 de 3')
}

async function fill(quantity = '1') {
  await userEvent.type(
    screen.getByLabelText('Quantidade a devolver de Camiseta'),
    quantity,
  )
  await userEvent.type(
    screen.getByLabelText('Motivo da devolução'),
    'Tamanho errado',
  )
}

const submit = () =>
  userEvent.click(screen.getByRole('button', { name: 'Registrar devolução' }))

describe('ReturnDialog', () => {
  beforeEach(() => {
    api.getSale.mockReset().mockResolvedValue({ data: sale() })
    api.createSaleReturn.mockReset()
    api.getSaleReceipt
      .mockReset()
      .mockResolvedValue({ data: { store: { name: 'Loja' } } })
    env.canManage = true
    env.connected = true
  })

  it('limits the quantity to what is left and keeps the button off until it is valid', async () => {
    await open()
    const button = screen.getByRole('button', { name: 'Registrar devolução' })
    await fill('3')
    expect(
      screen.getByText(
        'A quantidade passa do que ainda pode voltar. Restam 2.',
      ),
    ).toBeInTheDocument()
    expect(button).toBeDisabled()
    await userEvent.clear(
      screen.getByLabelText('Quantidade a devolver de Camiseta'),
    )
    await userEvent.type(
      screen.getByLabelText('Quantidade a devolver de Camiseta'),
      '2',
    )
    expect(button).toBeEnabled()
  })

  it('rejects a fraction of a unit', async () => {
    await open()
    await userEvent.type(
      screen.getByLabelText('Quantidade a devolver de Camiseta'),
      '1,5',
    )
    expect(screen.getByText('Quantidade inválida.')).toBeInTheDocument()
  })

  it('needs a reason', async () => {
    await open()
    await userEvent.type(
      screen.getByLabelText('Quantidade a devolver de Camiseta'),
      '1',
    )
    expect(
      screen.getByRole('button', { name: 'Registrar devolução' }),
    ).toBeDisabled()
  })

  it('sends back-to-stock on by default and off when unticked', async () => {
    api.createSaleReturn.mockResolvedValue(saved())
    await open()
    await fill()
    await userEvent.click(screen.getByLabelText('Voltar ao estoque: Camiseta'))
    await submit()
    await waitFor(() => expect(api.createSaleReturn).toHaveBeenCalled())
    const [saleId, body] = api.createSaleReturn.mock.calls[0]
    expect(saleId).toBe('sale-1')
    expect(body).toMatchObject({
      items: [{ saleItemId: 'i1', quantityMilli: 1000, restock: false }],
      refundMethod: 'CASH',
      reason: 'Tamanho errado',
    })
    expect(typeof body.clientRequestId).toBe('string')
    expect(body.approval).toBeUndefined()
  })

  it('offers cash only with an open drawer and Pix or card only when the sale paid that way', async () => {
    api.getSale.mockResolvedValue({
      data: sale({ payments: [{ id: 'p', method: 'PIX', amountCents: 9000 }] }),
    })
    await open(false)
    expect(screen.queryByLabelText(/Dinheiro/)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Pix/)).toBeChecked()
    expect(screen.queryByLabelText(/cartão/)).not.toBeInTheDocument()
    expect(
      screen.getByText('Dinheiro só sai de um caixa aberto.'),
    ).toBeInTheDocument()
  })

  it('offers the card reversal for a card sale', async () => {
    api.getSale.mockResolvedValue({
      data: sale({
        payments: [{ id: 'p', method: 'CREDIT_CARD', amountCents: 9000 }],
      }),
    })
    await open(true)
    expect(screen.getByLabelText(/Estorno no cartão/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Dinheiro/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/Pix/)).not.toBeInTheDocument()
  })

  it('summarises a cash return and says the money left the drawer', async () => {
    api.createSaleReturn.mockResolvedValue(saved())
    await open()
    await fill()
    await submit()
    const summary = await screen.findByTestId('return-summary')
    expect(summary).toHaveTextContent('Devolução registrada')
    expect(summary).toHaveTextContent('R$ 30,00')
    expect(summary).toHaveTextContent('já saiu da gaveta')
    expect(screen.queryByTestId('return-manual')).not.toBeInTheDocument()
  })

  it('tells the cashier to give the money back outside the system when it is manual', async () => {
    api.getSale.mockResolvedValue({
      data: sale({ payments: [{ id: 'p', method: 'PIX', amountCents: 9000 }] }),
    })
    api.createSaleReturn.mockResolvedValue(
      saved({ refundMethod: 'PIX', handledBy: 'MANUAL' }),
    )
    await open(false)
    await fill()
    await submit()
    expect(await screen.findByTestId('return-manual')).toHaveTextContent(
      'Devolva o valor por fora: Pix ou estorno na maquininha',
    )
  })

  it('asks a cashier for the manager PIN and resends the same request key with it', async () => {
    env.canManage = false
    api.createSaleReturn
      .mockRejectedValueOnce(
        problem(403, { code: 'approval_required', reason: 'return' }),
      )
      .mockResolvedValueOnce(saved())
    await open()
    await fill()
    await submit()
    await userEvent.type(await screen.findByLabelText('PIN do gerente'), '1234')
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar' }))
    await waitFor(() => expect(api.createSaleReturn).toHaveBeenCalledTimes(2))
    const [, first] = api.createSaleReturn.mock.calls[0]
    const [, second] = api.createSaleReturn.mock.calls[1]
    expect(first.approval).toBeUndefined()
    expect(second.approval).toEqual({ pin: '1234' })
    expect(second.clientRequestId).toBe(first.clientRequestId)
    expect(await screen.findByTestId('return-summary')).toBeInTheDocument()
  })

  it('says the PIN is wrong', async () => {
    env.canManage = false
    api.createSaleReturn
      .mockRejectedValueOnce(problem(403, { code: 'approval_required' }))
      .mockRejectedValueOnce(problem(403, { code: 'approval_invalid_pin' }))
    await open()
    await fill()
    await submit()
    await userEvent.type(await screen.findByLabelText('PIN do gerente'), '1234')
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar' }))
    expect(
      await screen.findByText('PIN incorreto. Tente de novo.'),
    ).toBeInTheDocument()
  })

  it('shows the wait in minutes after a long lockout', async () => {
    env.canManage = false
    api.createSaleReturn
      .mockRejectedValueOnce(problem(403, { code: 'approval_required' }))
      .mockRejectedValueOnce(
        problem(429, {
          code: 'approval_rate_limited',
          retryAfterSeconds: 1800,
        }),
      )
    await open()
    await fill()
    await submit()
    await userEvent.type(await screen.findByLabelText('PIN do gerente'), '1234')
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar' }))
    expect(await screen.findByText(/Aguarde 30 min/)).toBeInTheDocument()
  })

  it.each([
    [404, { code: undefined }, 'Venda não encontrada.'],
    [
      409,
      { code: 'return_sale_not_completed' },
      'Só uma venda concluída pode ter devolução.',
    ],
    [
      409,
      { code: 'return_request_id_reused' },
      'Esta devolução já foi registrada por outra pessoa.',
    ],
    [
      409,
      { code: 'sale_no_session_for_refund' },
      'Não há caixa aberto para devolver o dinheiro.',
    ],
    [
      422,
      { code: 'return_exceeds_sold', saleItemId: 'i1', remainingMilli: 1000 },
      'A quantidade passa do que ainda pode voltar. Restam 1.',
    ],
    [
      422,
      { code: 'return_method_not_used' },
      'A venda não foi paga desse jeito. Escolha outra forma.',
    ],
    [
      422,
      { code: 'return_item_not_found' },
      'Um dos itens não faz parte desta venda.',
    ],
    [403, { code: 'demo_action_disabled' }, 'Desligado na demonstração'],
    [500, {}, 'Não foi possível registrar a devolução.'],
  ])('words error %s %j', async (status, data, text) => {
    api.createSaleReturn.mockRejectedValue(problem(status, data))
    await open()
    await fill()
    await submit()
    expect(await screen.findByTestId('return-error')).toHaveTextContent(text)
  })

  it('says the return was not saved when the connection drops mid-request', async () => {
    api.createSaleReturn.mockRejectedValue(new Error('Network Error'))
    await open()
    await fill()
    await submit()
    expect(await screen.findByTestId('return-error')).toHaveTextContent(
      'Sem conexão. A devolução não foi registrada.',
    )
  })

  it('does not queue offline: it says it needs a connection and sends nothing', async () => {
    env.connected = false
    await render(<ReturnDialog saleId="sale-1" drawerOpen onClose={() => {}} />)
    expect(await screen.findByTestId('returns-offline')).toHaveTextContent(
      'precisa de conexão',
    )
    expect(api.getSale).not.toHaveBeenCalled()
    expect(api.createSaleReturn).not.toHaveBeenCalled()
  })

  it('lists the returns already made and lets them be printed again', async () => {
    api.getSale.mockResolvedValue({
      data: sale({
        returns: [
          {
            id: 'r0',
            createdAt: '2026-12-23T10:00:00Z',
            reason: 'Defeito',
            totalCents: 3000,
            refundMethod: 'CASH',
            items: [
              {
                id: 'x',
                saleItemId: 'i1',
                quantityMilli: 1000,
                amountCents: 3000,
                restock: false,
              },
            ],
          },
        ],
      }),
    })
    await open()
    const past = screen.getByTestId('past-returns')
    expect(within(past).getByText(/Defeito/)).toBeInTheDocument()
    await userEvent.click(
      within(past).getByRole('button', { name: 'Imprimir' }),
    )
    expect(await screen.findByText('DEVOLUÇÃO')).toBeInTheDocument()
    expect(
      screen.getByText('Avariado: não voltou ao estoque'),
    ).toBeInTheDocument()
  })
})
