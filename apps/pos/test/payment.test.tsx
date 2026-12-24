import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PaymentScreen } from '@/components/payment/payment-screen'
import { useCart } from '@/hooks/use-cart'
import { useSaleDraft } from '@/hooks/use-sale-draft'
import type { CartLine } from '@/lib/cart'
import { emptyCart } from '@/lib/cart'
import { loadCart, saveCart } from '@/lib/cart-storage'
import { listOutbox } from '@/lib/outbox'
import { onSessionEnded } from '@/lib/session-ended'
import type { SavedSale } from '@/lib/submit-sale'
import { timeoutFor } from '@/lib/timeouts'
import { render } from './helpers/render'

const api = vi.hoisted(() => ({ createSale: vi.fn() }))
vi.mock('@repo/api-client/hooks', () => api)

const plain = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ')

const line: CartLine = {
  variantId: 'v1',
  name: 'Camiseta',
  color: 'Preta',
  size: 'M',
  variantName: 'M / Preta',
  unit: 'UNIT',
  priceCents: 5990,
  stockMilli: 5000,
  quantityMilli: 1000,
  discountCents: 0,
  imageUrl: null,
}

const session = {
  id: 'sess-1',
  registerCode: 'CX1',
  registerName: 'Caixa 1',
  openedAt: '2026-12-24T10:00:00Z',
  openingFloatCents: 0,
  openedBy: null,
}

const saved = (over: Record<string, unknown> = {}) => ({
  status: 201,
  data: {
    id: 'sale-1',
    code: 'CX1-000001',
    totalCents: 5990,
    changeCents: 0,
    hasStockConflict: false,
    ...over,
  },
})

const problem = (status: number, data: Record<string, unknown>) =>
  Promise.reject({ response: { status, data } })

interface Spies {
  onDone: ReturnType<typeof vi.fn<(sale: SavedSale) => void>>
  onReprice: ReturnType<typeof vi.fn>
  onAlreadyPaid: ReturnType<typeof vi.fn>
}

function Harness({
  spies,
  canManage = false,
  discount = 0,
  quick = false,
}: {
  spies: Spies
  canManage?: boolean
  discount?: number
  quick?: boolean
}) {
  const { saleId } = useCart('pos:cart:store-1:sess-1')
  const draft = useSaleDraft('CX1', saleId)
  return (
    <PaymentScreen
      storeId="store-1"
      session={session}
      lines={[quick ? { ...line, quick: true } : line]}
      orderDiscountCents={discount}
      draft={draft}
      canManage={canManage}
      onBack={vi.fn()}
      onReprice={spies.onReprice}
      onSessionClosed={vi.fn()}
      onDone={spies.onDone}
      onAlreadyPaid={spies.onAlreadyPaid}
    />
  )
}

const mount = async (
  props: { canManage?: boolean; discount?: number; quick?: boolean } = {},
) => {
  const spies: Spies = {
    onDone: vi.fn(),
    onReprice: vi.fn(),
    onAlreadyPaid: vi.fn(),
  }
  // As in the app, the cart is saved: its sale id is kept there.
  saveCart('pos:cart:store-1:sess-1', {
    ...emptyCart,
    ...loadCart('pos:cart:store-1:sess-1'),
    lines: [line],
  })
  await render(<Harness spies={spies} {...props} />)
  return spies
}

const bodyOf = (call: number) => api.createSale.mock.calls[call][0]
const click = (name: string | RegExp) =>
  userEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
})

describe('PaymentScreen: totals and change', () => {
  it('charges the exact total in cash with one tap', async () => {
    api.createSale.mockResolvedValue(saved())
    const { onDone } = await mount()
    expect(plain(screen.getByTestId('remaining').textContent)).toBe('R$ 59,90')

    await click(/Receber R\$.59,90 e concluir/)

    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(bodyOf(0)).toMatchObject({
      origin: 'ONLINE',
      cashSessionId: 'sess-1',
      items: [{ variantId: 'v1', quantityMilli: 1000, unitPriceCents: 5990 }],
      payments: [{ method: 'CASH', amountCents: 5990, tenderedCents: 5990 }],
    })
    expect(bodyOf(0).code).toMatch(/^CX1-\d{6}$/)
    expect(bodyOf(0)).not.toHaveProperty('approval')
  })

  it('shows change for a cash tender above the total and sends it in cents', async () => {
    api.createSale.mockResolvedValue(saved({ changeCents: 4010 }))
    const { onDone } = await mount()
    await click('1')
    await click('00')
    await click('00')
    expect(plain(screen.getByTestId('received').textContent)).toBe('R$ 100,00')
    expect(plain(screen.getByTestId('change').textContent)).toBe('R$ 40,10')

    await click(/Receber R\$.59,90 e concluir/)

    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(bodyOf(0).payments).toEqual([
      { method: 'CASH', amountCents: 5990, tenderedCents: 10000 },
    ])
    expect(onDone.mock.calls[0][0].changeCents).toBe(4010)
  })

  it('splits across methods: partial payments wait, the last one sends', async () => {
    api.createSale.mockResolvedValue(saved())
    const { onDone } = await mount()
    await click('2')
    await click('00')
    await click('0')
    await click(/Lançar R\$.20,00/)
    expect(api.createSale).not.toHaveBeenCalled()
    expect(plain(screen.getByTestId('remaining').textContent)).toBe('R$ 39,90')

    await click(/Crédito/)
    await userEvent.selectOptions(screen.getByLabelText('Parcelas'), '3')
    await click(/Receber R\$.39,90 e concluir/)

    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const { payments } = bodyOf(0)
    expect(payments).toHaveLength(2)
    expect(payments[0]).toEqual({
      method: 'CASH',
      amountCents: 2000,
      tenderedCents: 2000,
    })
    expect(payments[1]).toMatchObject({
      method: 'CREDIT_CARD',
      amountCents: 3990,
      installments: 3,
    })
    expect(payments[1]).not.toHaveProperty('tenderedCents')
    const paid = payments.reduce(
      (sum: number, item: { amountCents: number }) => sum + item.amountCents,
      0,
    )
    expect(paid).toBe(5990)
  })

  it('applies the sale discount to what is left to receive', async () => {
    api.createSale.mockResolvedValue(saved({ totalCents: 5490 }))
    await mount({ discount: 500 })
    expect(plain(screen.getByTestId('remaining').textContent)).toBe('R$ 54,90')
    await click(/Receber R\$.54,90 e concluir/)
    await waitFor(() => expect(api.createSale).toHaveBeenCalled())
    expect(bodyOf(0)).toMatchObject({ orderDiscountCents: 500 })
    expect(bodyOf(0).payments[0]).toMatchObject({ amountCents: 5490 })
  })
})

describe('PaymentScreen: one request id per sale', () => {
  it('queues the sale with the same request id and code when the network drops', async () => {
    api.createSale.mockRejectedValueOnce(new Error('Network Error'))
    const { onDone } = await mount()
    await click(/Receber/)

    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const first = bodyOf(0)
    const done = onDone.mock.calls[0][0]
    expect(done.queued).toBe(true)
    expect(done.code).toBe(first.code)
    const [queued] = await listOutbox('store-1')
    expect(queued.id).toBe(first.clientRequestId)
    expect(queued.body).toMatchObject({
      clientRequestId: first.clientRequestId,
      code: first.code,
      origin: 'OFFLINE_SYNC',
      cashSessionId: 'sess-1',
      items: first.items,
      payments: first.payments,
    })
    expect(queued.body.occurredAt).toEqual(expect.any(String))
  })

  it.each([502, 503, 504])('queues the sale on a %i', async status => {
    api.createSale.mockImplementationOnce(() => problem(status, {}))
    const { onDone } = await mount()
    await click(/Receber/)
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(onDone.mock.calls[0][0].queued).toBe(true)
    expect(await listOutbox('store-1')).not.toHaveLength(0)
  })

  it('queues a sale refused with 401 and asks to sign in', async () => {
    api.createSale.mockImplementationOnce(() => problem(401, {}))
    const asked = vi.fn()
    const stop = onSessionEnded(asked)
    const { onDone } = await mount()
    await click(/Receber/)
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(onDone.mock.calls[0][0].queued).toBe(true)
    expect(screen.queryByText(/Confira os dados/)).toBeNull()
    expect(asked).toHaveBeenCalled()
    stop()
  })

  it('does not even try the server when the browser is offline', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const { onDone } = await mount()
    await click(/Receber/)
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(api.createSale).not.toHaveBeenCalled()
    expect(onDone.mock.calls[0][0].queued).toBe(true)
    online.mockRestore()
  })

  it('does not queue a Pix payment when the network drops', async () => {
    api.createSale.mockRejectedValueOnce(new Error('Network Error'))
    const { onDone } = await mount()
    const before = (await listOutbox('store-1')).length
    await click(/Pix/)
    await click(/Receber/)
    expect(
      await screen.findByText(/Pix precisa de internet/),
    ).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
    expect(await listOutbox('store-1')).toHaveLength(before)
  })

  it('takes the next sale code on sale_code_taken and keeps the request id', async () => {
    api.createSale
      .mockImplementationOnce(() => problem(409, { code: 'sale_code_taken' }))
      .mockResolvedValueOnce(saved())
    const { onDone } = await mount()
    await click(/Receber/)
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(bodyOf(1).clientRequestId).toBe(bodyOf(0).clientRequestId)
    expect(bodyOf(1).code).not.toBe(bodyOf(0).code)
  })
})

describe('PaymentScreen: a stalled request and a reload', () => {
  it('pays again with the same ids, so the server keeps one sale', async () => {
    // A server that is idempotent by clientRequestId; the first answer is lost.
    const sales = new Map<string, string>()
    let stall = true
    api.createSale.mockImplementation(
      (body: { clientRequestId: string; code: string }) => {
        const known = sales.has(body.clientRequestId)
        sales.set(body.clientRequestId, body.code)
        if (stall) return new Promise(() => {})
        return Promise.resolve({ ...saved(), status: known ? 200 : 201 })
      },
    )
    await mount()
    await click(/Receber/)
    await waitFor(() => expect(api.createSale).toHaveBeenCalledTimes(1))

    cleanup() // the reload
    stall = false
    const { onDone } = await mount()
    await click(/Receber/)

    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(bodyOf(1).clientRequestId).toBe(bodyOf(0).clientRequestId)
    expect(bodyOf(1).code).toBe(bodyOf(0).code)
    expect(sales.size).toBe(1)
  })

  it('gives the sale request about ten seconds, and never other writes', () => {
    expect(timeoutFor('post', '/sales')).toBe(10_000)
    expect(timeoutFor('post', '/cash-sessions')).toBe(0)
  })

  it('does not treat a changed cart as paid when an earlier sale answers', async () => {
    const response = saved({
      items: [{ variantId: 'other', quantityMilli: 1000 }],
    })
    api.createSale.mockResolvedValue({ ...response, status: 200 })
    const { onDone, onAlreadyPaid } = await mount()
    await click(/Receber/)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'já tinha sido registrada como CX1-000001',
    )
    expect(onDone).not.toHaveBeenCalled()
    expect(onAlreadyPaid).toHaveBeenCalledWith(
      [{ variantId: 'other', quantityMilli: 1000 }],
      expect.stringContaining('CX1-000001'),
    )
  })
})

describe('PaymentScreen: manager approval', () => {
  it('opens the PIN dialog and resends the same body with the PIN', async () => {
    api.createSale
      .mockImplementationOnce(() =>
        problem(403, { code: 'approval_required', reason: 'discount' }),
      )
      .mockResolvedValueOnce(saved())
    const { onDone } = await mount({ discount: 800 })
    await click(/Receber/)

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Desconto acima de 10%')
    await userEvent.type(screen.getByLabelText('PIN do gerente'), '4821')
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar' }))

    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const { approval, ...rest } = bodyOf(1)
    expect(approval).toEqual({ pin: '4821' })
    expect(rest).toEqual(bodyOf(0))
  })

  it('says the PIN is wrong and lets the cashier try again', async () => {
    api.createSale
      .mockImplementationOnce(() =>
        problem(403, { code: 'approval_required', reason: 'discount' }),
      )
      .mockImplementationOnce(() =>
        problem(403, { code: 'approval_invalid_pin' }),
      )
    await mount({ discount: 800 })
    await click(/Receber/)
    await userEvent.type(await screen.findByLabelText('PIN do gerente'), '1111')
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar' }))
    expect(
      await screen.findByText('PIN incorreto. Tente de novo.'),
    ).toBeInTheDocument()
    // The explanation stays the one the server first gave.
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Desconto acima de 10%',
    )
    expect(screen.getByLabelText('PIN do gerente')).toHaveValue('')
  })

  it('shows the wait after too many wrong PINs and blocks the button', async () => {
    api.createSale
      .mockImplementationOnce(() =>
        problem(403, { code: 'approval_required', reason: 'discount' }),
      )
      .mockImplementationOnce(() =>
        problem(429, { code: 'approval_rate_limited', retryAfterSeconds: 42 }),
      )
    await mount({ discount: 800 })
    await click(/Receber/)
    await userEvent.type(await screen.findByLabelText('PIN do gerente'), '1111')
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar' }))
    expect(await screen.findByText(/Aguarde 42 s/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('PIN do gerente'), '2222')
    expect(screen.getByRole('button', { name: 'Autorizar' })).toBeDisabled()
  })
})

describe('PaymentScreen: stock_insufficient', () => {
  const noStock = () =>
    problem(409, {
      code: 'stock_insufficient',
      variants: [{ variantId: 'v1', quantityMilli: 0 }],
    })

  it('lets a manager sell anyway without a PIN', async () => {
    api.createSale
      .mockImplementationOnce(noStock)
      .mockResolvedValueOnce(saved({ hasStockConflict: true }))
    const { onDone } = await mount({ canManage: true })
    await click(/Receber/)
    expect(await screen.findByText('Estoque insuficiente')).toBeInTheDocument()
    await click('Vender mesmo assim')
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(bodyOf(1)).toMatchObject({ stockOverride: true })
    expect(bodyOf(1)).not.toHaveProperty('approval')
    expect(bodyOf(1).clientRequestId).toBe(bodyOf(0).clientRequestId)
  })

  it('sells a product registered on the spot without the stock prompt for a manager', async () => {
    api.createSale.mockResolvedValue(saved({ hasStockConflict: true }))
    const { onDone } = await mount({ canManage: true, quick: true })
    await click(/Receber/)
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(api.createSale).toHaveBeenCalledTimes(1)
    expect(bodyOf(0)).toMatchObject({ stockOverride: true })
    expect(screen.queryByText('Estoque insuficiente')).not.toBeInTheDocument()
  })

  it('asks a cashier to call the manager and sends override with the PIN', async () => {
    api.createSale
      .mockImplementationOnce(noStock)
      .mockResolvedValueOnce(saved())
    const { onDone } = await mount()
    await click(/Receber/)
    await click('Chamar o gerente')
    expect(await screen.findByText(/Vender sem estoque/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('PIN do gerente'), '9090')
    await userEvent.click(screen.getByRole('button', { name: 'Autorizar' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(bodyOf(1)).toMatchObject({
      stockOverride: true,
      approval: { pin: '9090' },
    })
  })
})

describe('PaymentScreen: other refusals', () => {
  it('refreshes prices on sale_price_changed and starts a new request id', async () => {
    api.createSale
      .mockImplementationOnce(() =>
        problem(409, {
          code: 'sale_price_changed',
          variants: [{ variantId: 'v1', currentPriceCents: 6490 }],
        }),
      )
      .mockResolvedValueOnce(saved())
    const spies = await mount()
    await click(/Receber/)
    await waitFor(() =>
      expect(spies.onReprice).toHaveBeenCalledWith({ v1: 6490 }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Os preços mudaram',
    )
    expect(spies.onDone).not.toHaveBeenCalled()

    await click(/Receber/)
    await waitFor(() => expect(spies.onDone).toHaveBeenCalled())
    expect(bodyOf(1).clientRequestId).not.toBe(bodyOf(0).clientRequestId)
  })

  it.each([
    ['sale_payment_mismatch', 'Os pagamentos não fecham'],
    ['sale_tendered_too_low', 'menor que o valor a pagar'],
    ['sale_discount_too_high', 'desconto é maior'],
    ['sale_variant_unavailable', 'foi desativado'],
    ['something_new', 'Não foi possível concluir a venda'],
  ])('explains %s', async (code, text) => {
    api.createSale.mockImplementationOnce(() => problem(422, { code }))
    const { onDone } = await mount()
    await click(/Receber/)
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(onDone).not.toHaveBeenCalled()
  })
})
